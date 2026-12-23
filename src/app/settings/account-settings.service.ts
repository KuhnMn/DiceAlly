import { Injectable, OnDestroy, effect, inject, signal } from '@angular/core';
import { FirebaseDatabaseClient } from '../characters/sync/firebase-database-client';
import { APP_RUNTIME_CONFIG } from '../app.tokens';
import { AccountService } from '../auth/account.service';
import { Theme, ThemeService } from '../services/theme.service';
import { CORE_2024, SourceBookFilterService } from '../editor/source-book-filter.service';
import { AccountSetting, SettingsCache, SETTING_KEYS, SettingKey, validSetting, acknowledgeSetting } from './account-settings';
import { GameDataSettings, installedSupplementLink, parseRulesSource, parseSupplementLink, supplementLinkKey } from '../content/game-data-settings';
import { IndexedDbContentCache } from '../content/content-cache';
import { CachedSupplementLink, CloudSupplementLink, mergeSupplementLink, readSupplementLink, supplementLinkId } from './supplement-link-sync';

/** Small preferences sync independently: changing a theme never overwrites the Source Books selection. */
@Injectable({ providedIn: 'root' })
export class AccountSettingsService implements OnDestroy {
  private readonly account = inject(AccountService);
  private readonly config = inject(APP_RUNTIME_CONFIG).firebase;
  private readonly theme = inject(ThemeService);
  private readonly books = inject(SourceBookFilterService);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly pending = signal(0);
  private readonly gameDataValue = signal<GameDataSettings | undefined>(undefined);
  readonly gameData = this.gameDataValue.asReadonly();
  private uid = '';
  private cache: SettingsCache = {};
  private links = new Map<string, CachedSupplementLink>();
  private observed = { theme: '', sourceBooks: '' };
  private running?: Promise<void>;
  private rerun = false;
  private readonly reconnect = () => void this.sync();
  private readonly interval = typeof window === 'undefined' ? undefined : setInterval(this.reconnect, 60_000);

  constructor() {
    if (typeof window !== 'undefined') window.addEventListener('online', this.reconnect);
    effect(() => {
      const uid = this.account.accessible() ? this.account.user()?.uid ?? '' : '';
      const theme = this.theme.currentTheme();
      const sourceBooks = this.books.selected();
      if (uid !== this.uid) {
        this.activate(uid);
        if (uid) void this.sync();
        return;
      }
      if (!uid) return;
      const values = { theme: JSON.stringify(theme), sourceBooks: JSON.stringify([...sourceBooks].sort()) };
      let changed = false;
      for (const key of ['theme', 'sourceBooks'] as const) {
        if (values[key] === this.observed[key]) continue;
        const setting = { value: values[key], mutationId: crypto.randomUUID(), pending: true };
        if (!validSetting(key, setting)) { this.error.set('Preference exceeds the supported settings limits.'); continue; }
        this.cache[key] = setting;
        this.observed[key] = values[key];
        changed = true;
      }
      if (changed) { this.persist(); void this.sync(); }
    });
  }
  ngOnDestroy() {
    clearInterval(this.interval);
    if (typeof window !== 'undefined') window.removeEventListener('online', this.reconnect);
  }
  get gameDataAccount(): string | undefined {
    return this.account.accessible() ? this.account.user()?.uid : undefined;
  }
  async readDefaultSource() {
    const user = this.account.user();
    if (!user || !this.config || this.gameDataAccount !== user.uid) return;
    const client = new FirebaseDatabaseClient(this.config.databaseURL, () => user.getIdToken(),
      () => this.gameDataAccount === user.uid);
    const value = await client.read('config/defaultSource');
    return value == null ? undefined : parseRulesSource(value);
  }

  changeGameData(uid: string | undefined, change: (settings: GameDataSettings) => GameDataSettings): boolean {
    if (!uid || uid !== this.gameDataAccount) return false;
    if (uid !== this.uid) this.activate(uid);
    const previous = this.gameData() ?? { supplements: [] };
    const next = change(previous);
    const source = next.source ? parseRulesSource(next.source) : undefined;
    const sourceValue = source ? JSON.stringify(source) : undefined;
    const links = new Map(next.supplements.map(value => {
      const link = parseSupplementLink(value);
      return [supplementLinkKey(link), link];
    }));
    const previousLinks = new Map(previous.supplements.map(link => [supplementLinkKey(link), link]));
    if (sourceValue && sourceValue !== this.cache.rulesSource?.value) {
      const setting = { value: sourceValue, mutationId: crypto.randomUUID(), pending: true };
      if (!validSetting('rulesSource', setting)) { this.error.set('Rules library settings exceed the supported limits.'); return false; }
      this.cache.rulesSource = setting;
    }
    for (const [key, link] of links) {
      if (!previousLinks.has(key)) this.queueLink(key, link, false);
    }
    for (const [key, link] of previousLinks) {
      if (!links.has(key)) this.queueLink(key, link, true);
    }
    this.applyGameData();
    this.persist();
    void this.sync();
    return true;
  }
  private queueLink(key: string, link: CloudSupplementLink | Pick<CloudSupplementLink, 'url' | 'profile'>, deleted: boolean) {
    this.links.set(key, { ...link, deleted, revision: this.links.get(key)?.revision ?? 0, pending: crypto.randomUUID() });
  }
  private activate(uid: string) {
    this.uid = uid;
    this.cache = {};
    this.links = new Map();
    this.error.set('');
    if (uid) {
      try {
        const stored = JSON.parse(localStorage.getItem(`dice-ally-settings-${uid}`) ?? '{}');
        for (const key of SETTING_KEYS) {
          const value = stored[key];
          if (validSetting(key, value)) this.cache[key] = { ...value, pending: Reflect.get(value, 'pending') === true };
        }
        for (const value of Array.isArray(stored.supplementLinks) ? stored.supplementLinks : []) {
          const link = readSupplementLink(value);
          if (link) this.links.set(supplementLinkKey(link), { ...link, pending: typeof value.pending === 'string' ? value.pending : undefined });
        }
        // Preserve this device's pre-sync preferences once, without copying account A into account B.
        if (!localStorage.getItem('dice-ally-settings-first-account')) {
          this.cache.theme ??= { value: JSON.stringify(this.theme.currentTheme()), mutationId: crypto.randomUUID(), pending: false };
          this.cache.sourceBooks ??= { value: JSON.stringify(this.books.selected()), mutationId: crypto.randomUUID(), pending: false };
          localStorage.setItem('dice-ally-settings-first-account', uid);
        }
      } catch { /* Use defaults when local preferences are unavailable. */ }
    }
    this.apply();
    if (uid) this.persist();
    else this.pending.set(0);
  }
  private apply() {
    this.observed = { theme: this.cache.theme?.value ?? '"dark-mc"', sourceBooks: this.cache.sourceBooks?.value ?? JSON.stringify(CORE_2024) };
    this.theme.setTheme(JSON.parse(this.observed.theme) as Theme);
    this.books.setSelection(JSON.parse(this.observed.sourceBooks) as string[]);
    this.applyGameData();
  }
  private applyGameData() {
    const source = this.cache.rulesSource ? parseRulesSource(JSON.parse(this.cache.rulesSource.value)) : undefined;
    const supplements = [...this.links.values()].flatMap(({ url, profile, deleted }) => deleted ? [] : [{ url, profile }]);
    this.gameDataValue.set(source || this.links.size ? { source, supplements } : undefined);
  }
  private persist() {
    this.pending.set(Object.values(this.cache).filter(value => value?.pending).length
      + [...this.links.values()].filter(link => link.pending).length);
    try {
      localStorage.setItem(`dice-ally-settings-${this.uid}`, JSON.stringify({ ...this.cache, supplementLinks: [...this.links.values()] }));
      return true;
    } catch {
      this.error.set('Preferences could not be saved on this device. Keep the page open until settings sync succeeds.');
      return false;
    }
  }
  sync(): Promise<void> {
    if (this.running) {
      this.rerun = true;
      return this.running.then(async () => { if (this.running) await this.running; });
    }
    this.running = this.run().finally(() => {
      this.running = undefined;
      if (this.rerun) { this.rerun = false; void this.sync(); }
    });
    return this.running;
  }
  private async run() {
    const user = this.account.user();
    if (!user || !this.account.accessible() || !this.config) return;
    if (this.uid !== user.uid) this.activate(user.uid);
    const uid = user.uid;
    const active = () => this.uid === uid && this.account.user()?.uid === uid && this.account.accessible();
    this.busy.set(true);
    this.error.set('');
    try {
      const request = async (path: string, setting?: AccountSetting | CloudSupplementLink) => {
        const token = await user.getIdToken();
        if (!active()) throw new Error('Account changed.');
        const url = `${this.config!.databaseURL.replace(/\/$/, '')}/users/${encodeURIComponent(uid)}/settings${path}.json?auth=${encodeURIComponent(token)}${setting ? '&print=silent' : ''}`;
        const response = await fetch(url, { method: setting ? 'PUT' : 'GET', cache: 'no-store',
          headers: { 'Content-Type': 'application/json' }, body: setting ? JSON.stringify(setting) : undefined,
          signal: AbortSignal.timeout(20_000) });
        if (!response.ok) throw new Error('Settings sync failed. Publish the latest database rules and check your connection.');
        return response;
      };
      const remote = await (await request('')).json() as (Partial<Record<SettingKey, unknown>> & { supplementLinks?: Record<string, unknown> }) | null;
      if (!active()) return;
      for (const [id, value] of Object.entries(remote?.supplementLinks ?? {})) {
        const link = readSupplementLink(value);
        if (!link || link.revision === 0 || !/^[a-f0-9]{64}$/.test(id)) throw new Error('Invalid cloud supplement link.');
        const key = supplementLinkKey(link);
        if (await supplementLinkId(key) !== id) throw new Error('Invalid cloud supplement link identity.');
        if (!active()) return;
        this.links.set(key, mergeSupplementLink(this.links.get(key), link));
      }
      for (const key of SETTING_KEYS) {
        const value = remote?.[key];
        if (value != null && !validSetting(key, value)) throw new Error(`Invalid cloud setting: ${key}.`);
        if (this.cache[key]?.pending) continue;
        if (value) this.cache[key] = { ...value as AccountSetting, pending: false };
        else if (this.cache[key]) this.cache[key] = { ...this.cache[key]!, mutationId: crypto.randomUUID(), pending: true };
      }
      if (typeof indexedDB !== 'undefined') {
        await this.seedGameData(uid, active);
        if (!active()) return;
      }
      this.apply();
      this.persist();
      for (const key of SETTING_KEYS) {
        const current = this.cache[key];
        if (!current?.pending || !active()) continue;
        const uploaded = { value: current.value, mutationId: current.mutationId };
        if (!validSetting(key, remote?.[key]) || remote![key].mutationId !== uploaded.mutationId) {
          await request(`/${key}`, uploaded);
        }
        if (!active()) return;
        acknowledgeSetting(this.cache, key, uploaded);
        this.persist();
      }
      for (const [key, link] of [...this.links]) {
        if (!link.pending || !active()) continue;
        const id = await supplementLinkId(key);
        if (!active() || this.links.get(key)?.pending !== link.pending) continue;
        const uploaded = { url: link.url, profile: link.profile, deleted: link.deleted, revision: link.revision + 1 };
        try {
          await request(`/supplementLinks/${id}`, uploaded);
        } catch (error) {
          // A second device may have advanced this exact link after our initial read.
          const latest = readSupplementLink(await (await request(`/supplementLinks/${id}`)).json());
          if (!active()) return;
          if (!latest || latest.revision <= link.revision || supplementLinkKey(latest) !== key) throw error;
          const merged = mergeSupplementLink(this.links.get(key), latest);
          this.links.set(key, merged);
          if (merged.pending) this.rerun = true;
          this.applyGameData();
          this.persist();
          continue;
        }
        if (!active()) return;
        const current = this.links.get(key);
        this.links.set(key, current?.pending === link.pending ? uploaded : { ...current!, revision: uploaded.revision });
        this.applyGameData();
        this.persist();
      }
    } catch (error) { if (active()) this.error.set(error instanceof Error ? error.message : 'Settings sync failed.'); }
    finally { this.busy.set(false); }
  }
  private async seedGameData(uid: string, active: () => boolean) {
    try {
      const marker = `dice-ally-game-data-seeded-${uid}`;
      if (localStorage.getItem('dice-ally-settings-first-account') !== uid || localStorage.getItem(marker)) return;
      const cache = new IndexedDbContentCache();
      const source = await cache.savedSource('development-local');
      if (!source) return;
      const revision = await cache.active('development-local', source);
      if (!active()) return;
      if (!this.cache.rulesSource) {
        const value = JSON.stringify(parseRulesSource(source));
        const setting = { value, mutationId: crypto.randomUUID(), pending: true };
        if (validSetting('rulesSource', setting)) this.cache.rulesSource = setting;
      }
      for (const file of revision?.homebrewFiles ?? []) {
        const link = installedSupplementLink(file);
        if (link && !this.links.has(supplementLinkKey(link))) this.queueLink(supplementLinkKey(link), link, false);
      }
      if (this.persist()) localStorage.setItem(marker, '1');
    } catch { /* Local library access must not interrupt account settings sync. */ }
  }
}
