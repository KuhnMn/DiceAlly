import { Injectable, OnDestroy, computed, effect, inject, signal, untracked } from '@angular/core';
import { IndexedDbContentCache, RevisionRemovalProgress } from './content-cache';
import { ContentSource, ImportDiagnostic, ImportProgress, ImportRevision, SupplementProfile, validateSource } from './content.model';
import { IMPORT_BUSY } from './import-activity';
import { ContentImportRequest } from './content-import-request';
import { resolveCommit } from './github-source';
import { requiresContentReimport } from './content-compatibility';
import { AccountSettingsService } from '../settings/account-settings.service';
import { installedSupplementLink, SupplementLink, supplementLinkKey, supplementUrl } from './game-data-settings';

const emptySource: ContentSource = { owner: '', repository: '', branch: 'main', directory: 'data' };

@Injectable({ providedIn: 'root' })
export class ContentImportService implements OnDestroy {
  private initialization?: Promise<void>;

  initialize(): Promise<void> {
    return this.initialization ??= this.loadInstalledLibrary();
  }

  source = { ...emptySource };
  readonly loadingDefault = signal(false);
  private presetRequest = 0;

  // Fetch only on the protected Game Data screen. Never persist a suggestion on its own.
  async prepareRepository() {
    await this.initialize();
    const uid = this.accountSettings.gameDataAccount;
    if (!uid || this.accountGameData()?.source || this.revision() || this.source.owner || this.source.repository) return;
    const request = ++this.presetRequest;
    const initial = JSON.stringify(this.source);
    this.loadingDefault.set(true);
    try {
      const preset = await this.accountSettings.readDefaultSource();
      if (preset && request === this.presetRequest && uid === this.accountSettings.gameDataAccount &&
          !this.accountGameData()?.source && !this.revision() && initial === JSON.stringify(this.source)) {
        this.source = preset;
      }
    } catch {
      // Unconfigured, offline or denied. The manual repository form remains usable.
    } finally {
      if (request === this.presetRequest) this.loadingDefault.set(false);
    }
  }
  private readonly accountSettings = inject(AccountSettingsService);
  readonly accountGameData = this.accountSettings.gameData;
  get canSyncGameData() { return !!this.accountSettings.gameDataAccount; }
  private sourceAccount?: string;
  private appliedAccountSource?: string;
  constructor() {
    effect(() => {
      const uid = this.accountSettings.gameDataAccount;
      const source = this.accountGameData()?.source;
      untracked(() => {
        if (uid !== this.sourceAccount) {
          this.sourceAccount = uid;
          ++this.presetRequest;
          this.loadingDefault.set(false);
          this.appliedAccountSource = undefined;
          this.source = { ...(this.revision()?.source ?? emptySource) };
        }
        if (source && (!this.appliedAccountSource || JSON.stringify(this.source) === this.appliedAccountSource)) {
          this.source = { ...source };
          this.appliedAccountSource = JSON.stringify(source);
        }
      });
    });
  }
  readonly supplementInputs: Record<SupplementProfile, { url: string; file?: File }> = {
    brew: { url: '' }, ua: { url: '' },
  };
  get homebrewUrl() { return this.supplementInputs.brew.url; }
  set homebrewUrl(value: string) { this.supplementInputs.brew.url = value; }
  get homebrewFile() { return this.supplementInputs.brew.file; }
  set homebrewFile(value: File | undefined) { this.supplementInputs.brew.file = value; }
  readonly busy = inject(IMPORT_BUSY);
  readonly importing = signal(false);
  readonly importTitle = signal('Importing Game Data');
  phaseLabel(phase: ImportProgress['phase']): string {
    return { resolve: 'Resolving Revision', discover: 'Finding Files', download: 'Downloading Files',
      read: 'Reading JSON File', validate: 'Checking File Schema', map: 'Preparing File Entries',
      'copy-library': 'Copying Installed Rules', inherit: 'Resolving Inherited Entries',
      link: 'Checking References', materialize: 'Building Content', finalize: 'Preparing Library for Installation',
      complete: 'Complete' }[phase];
  }
  readonly message = signal('');
  readonly updateMessage = signal('');
  readonly checkingRules = signal(false);
  readonly checkingHomebrewFiles = signal<ReadonlySet<string>>(new Set());
  readonly homebrewMessages = signal<Record<string, string>>({});
  readonly progress = signal<ImportProgress | null>(null);
  readonly revision = signal<ImportRevision | undefined>(undefined);
  readonly diagnostics = signal<ImportDiagnostic[]>([]);
  readonly hasImportErrors = computed(() => this.diagnostics().some(issue => issue.severity === 'error'));
  readonly diagnosticGroups = computed(() => {
    const packages = new Map((this.revision()?.homebrewFiles ?? []).map(file =>
      [`homebrew/${file.profile === 'ua' ? 'ua/' : ''}${file.id}.json`, file]));
    const groups = new Map<string, { key: string; file: string; packageLabel?: string; errors: number; warnings: number; issues: ImportDiagnostic[] }>();
    for (const issue of this.diagnostics()) {
      const key = issue.file || 'Import';
      const file = issue.fileName || issue.file || 'Import';
      let group = groups.get(key);
      if (!group) {
        const packageLabel = key.startsWith('homebrew/ua/') ? 'Prerelease' : key.startsWith('homebrew/') ? 'Homebrew' : undefined;
        group = { key, file, packageLabel, errors: 0, warnings: 0, issues: [] };
        groups.set(key, group);
      }
      if (issue.severity === 'error') group.errors++;
      else group.warnings++;
      group.issues.push(issue);
    }
    const labels = new Map<string, number>();
    for (const group of groups.values()) {
      const label = JSON.stringify([group.file, group.packageLabel]);
      labels.set(label, (labels.get(label) ?? 0) + 1);
    }
    return [...groups.values()].sort((a, b) => b.errors - a.errors).map(group => ({
      ...group,
      packageLabel: group.packageLabel && (labels.get(JSON.stringify([group.file, group.packageLabel])) ?? 0) > 1
        ? `${group.packageLabel} · ${packages.get(group.key)?.url || group.key.split('/').at(-1)?.slice(0, 12)}`
        : group.packageLabel,
      issues: group.issues.sort((a, b) => Number(b.severity === 'error') - Number(a.severity === 'error')),
    }));
  });
  readonly cachedRevisions = signal<Awaited<ReturnType<IndexedDbContentCache['revisions']>>>([]);
  readonly storage = signal<StorageEstimate | undefined>(undefined);
  readonly removal = signal<(RevisionRemovalProgress & { revisionId: string }) | null>(null);
  private readonly cache = new IndexedDbContentCache();
  private worker?: Worker;
  private rulesCheck?: AbortController;
  private readonly homebrewChecks = new Map<string, Worker>();
  private readonly namespace = 'development-local';

  private async loadInstalledLibrary(): Promise<void> {
    if (typeof indexedDB === 'undefined') return;
    this.busy.set(true);
    try {
      const localSource = await this.cache.savedSource(this.namespace);
      this.source = { ...(this.accountGameData()?.source ?? localSource ?? emptySource) };
      this.appliedAccountSource = this.accountGameData()?.source ? JSON.stringify(this.source) : undefined;
      try {
        const removed = await this.cache.recover(this.namespace);
        if (removed) this.message.set(`Removed ${removed} interrupted import(s). Installed content retained.`);
      } catch (error) { this.message.set(String(error)); }
      this.revision.set(localSource ? await this.cache.active(this.namespace, localSource) : undefined);
      const revision = this.revision();
      if (revision && requiresContentReimport(revision)) {
        this.message.set('Reimport required: the installed library uses an older adapter or schema snapshot. Saved characters remain available.');
      }
      await this.refreshStorage();
    } catch (error) { this.message.set(String(error)); }
    finally { this.busy.set(false); }
  }

  async check(): Promise<void> {
    if (this.busy() || this.checkingRules()) return;
    const controller = new AbortController();
    this.rulesCheck = controller;
    this.checkingRules.set(true);
    this.updateMessage.set('Checking for updates…');
    try {
      const source = validateSource(this.source);
      const installed = await this.cache.active(this.namespace, source);
      if (this.rulesCheck !== controller) return;
      if (installed && requiresContentReimport(installed)) {
        this.updateMessage.set('Reimport required: the installed library uses an older adapter or schema snapshot.');
        return;
      }
      const head = await resolveCommit(source, undefined, controller.signal);
      if (this.rulesCheck === controller) this.updateMessage.set(installed?.commit === head ? 'Installed content is current.' : `Revision ${head.slice(0, 12)} is available. Import when ready.`);
    } catch (error) { if (this.rulesCheck === controller) this.updateMessage.set(String(error)); }
    finally {
      if (this.rulesCheck === controller) { this.rulesCheck = undefined; this.checkingRules.set(false); }
    }
  }
  async start(): Promise<void> {
    if (this.busy()) return;
    this.updateMessage.set('');
    this.busy.set(true);
    try {
      const source = validateSource(this.source);
      await this.runImport({ action: 'import', namespace: this.namespace, source });
    } catch (error) { this.busy.set(false); this.message.set(String(error)); }
  }
  chooseHomebrew(event: Event, profile: SupplementProfile = 'brew') {
    this.supplementInputs[profile].file = (event.target as HTMLInputElement).files?.[0];
  }
  async removeHomebrew(fileId: string) {
    if (this.busy()) return;
    this.busy.set(true);
    try {
      const source = validateSource(this.revision()?.source ?? await this.cache.savedSource(this.namespace) ?? this.source);
      await this.runImport({ action: 'remove-homebrew', namespace: this.namespace, source, fileId });
    } catch (error) { this.busy.set(false); this.message.set(String(error)); }
  }
  async checkHomebrew(fileId: string) {
    if (this.busy() || this.homebrewChecks.has(fileId)) return;
    const revision = this.revision();
    const file = revision?.homebrewFiles?.find(file => file.id === fileId);
    if (!revision || !file?.url) return;
    let worker: Worker | undefined;
    const finish = (text: string) => {
      if (this.homebrewChecks.get(fileId) !== worker) return;
      this.homebrewChecks.delete(fileId);
      this.checkingHomebrewFiles.update(ids => { const next = new Set(ids); next.delete(fileId); return next; });
      worker?.terminate();
      if (this.revision()?.id === revision.id) this.homebrewMessages.update(messages => ({ ...messages, [fileId]: text }));
    };
    try {
      if (typeof Worker === 'undefined') throw new Error('Update checks require browser Web Workers.');
      const source = validateSource(revision.source);
      worker = new Worker(new URL('./content.worker', import.meta.url), { type: 'module' });
      this.homebrewChecks.set(fileId, worker);
      this.checkingHomebrewFiles.update(ids => new Set([...ids, fileId]));
      this.homebrewMessages.update(messages => ({ ...messages, [fileId]: 'Checking for updates…' }));
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') return;
        if (data.type === 'homebrew-checked' && data.fileId === fileId) {
          finish(data.revisionId && data.revisionId !== revision.id ? 'The library changed. Refresh this page and check again.'
            : data.state === 'current' ? `Installed ${file.profile === 'ua' ? 'prerelease' : 'homebrew'} is current.` : 'Updated content is available. Choose Update to install it.');
        } else finish(data.message ?? 'The update check did not return a result. Please try again.');
      };
      worker.onerror = () => finish('The update check stopped unexpectedly. Please try again.');
      worker.postMessage({ action: 'check-homebrew', namespace: this.namespace, source, fileId });
    } catch (error) {
      if (worker) finish(String(error));
      else this.homebrewMessages.update(messages => ({ ...messages, [fileId]: String(error) }));
    }
  }
  async refreshHomebrew(fileId: string) {
    if (this.busy()) return;
    const revision = this.revision();
    const file = revision?.homebrewFiles?.find(file => file.id === fileId);
    if (!revision || !file?.url) return;
    this.busy.set(true);
    try {
      await this.runImport({ action: 'update-homebrew', namespace: this.namespace, source: validateSource(revision.source), fileId });
    } catch (error) {
      this.busy.set(false); this.message.set(String(error));
      this.homebrewMessages.update(messages => ({ ...messages, [fileId]: String(error) }));
    }
  }
  cancelUpdateChecks() {
    if (this.rulesCheck) {
      this.rulesCheck.abort(); this.rulesCheck = undefined; this.checkingRules.set(false);
      this.updateMessage.set('Update check cancelled.');
    }
    for (const [fileId, worker] of this.homebrewChecks) {
      worker.terminate();
      this.homebrewMessages.update(messages => ({ ...messages, [fileId]: 'Update check cancelled.' }));
    }
    this.homebrewChecks.clear(); this.checkingHomebrewFiles.set(new Set());
  }
  async startHomebrew(from: 'url' | 'file', profile: SupplementProfile = 'brew') {
    const input = this.supplementInputs[profile];
    if (this.busy()) return;
    if (from === 'file' && !input.file) return;
    if (from === 'url' && !input.url.trim()) return;
    this.busy.set(true);
    try {
      // Add to the installed source rather than any unsaved edits to the repository form.
      const source = validateSource(await this.cache.savedSource(this.namespace) ?? this.revision()?.source ?? this.source);
      await this.runImport({ action: 'homebrew', namespace: this.namespace, source, profile,
        ...(from === 'url' ? { url: input.url.trim() } : { file: input.file }) });
    } catch (error) { this.busy.set(false); this.message.set(String(error)); }
  }
  hasLocalSupplement(link: SupplementLink): boolean {
    return this.revision()?.homebrewFiles?.some(file => {
      const installed = installedSupplementLink(file);
      return installed && supplementLinkKey(installed) === supplementLinkKey(link);
    }) ?? false;
  }
  async saveGameDataSettings() {
    const uid = this.accountSettings.gameDataAccount;
    try {
      const source = validateSource(this.source);
      await this.accountSettings.sync();
      if (this.accountSettings.changeGameData(uid, settings => ({ ...settings, source }))) {
        this.appliedAccountSource = JSON.stringify(source);
        this.source = { ...source };
        this.updateMessage.set('Repository selection saved to your account.');
      }
    } catch (error) { this.updateMessage.set(String(error)); }
  }
  forgetSupplement(link: SupplementLink) {
    this.accountSettings.changeGameData(this.accountSettings.gameDataAccount, settings => ({
      ...settings, supplements: settings.supplements.filter(entry => supplementLinkKey(entry) !== supplementLinkKey(link)),
    }));
  }
  saveSupplement(link: SupplementLink) {
    this.accountSettings.changeGameData(this.accountSettings.gameDataAccount, settings => ({
      ...settings, supplements: [...settings.supplements, link],
    }));
  }
  async importSavedSupplement(link: SupplementLink) {
    if (this.busy() || this.hasLocalSupplement(link)) return;
    this.supplementInputs[link.profile].url = link.url;
    await this.startHomebrew('url', link.profile);
  }
  private async runImport(request: Exclude<ContentImportRequest, { action: 'cancel' | 'check-homebrew' }>) {
    if (typeof Worker === 'undefined') throw new Error('Content imports require browser Web Workers.');
    this.busy.set(true);
    this.cancelUpdateChecks();
    if (request.action === 'update-homebrew') this.homebrewMessages.update(messages => ({ ...messages, [request.fileId]: 'Updating…' }));
    this.diagnostics.set([]);
    this.progress.set(null);
    const installedFile = 'fileId' in request ? this.revision()?.homebrewFiles?.find(file => file.id === request.fileId) : undefined;
    const uid = this.accountSettings.gameDataAccount;
    const profile = request.action === 'homebrew' ? request.profile : installedFile?.profile;
    const sourceLabel = profile === 'ua' ? 'Prerelease' : 'Homebrew';
    const operation = request.action === 'update-homebrew' ? 'Updating'
      : request.action === 'remove-homebrew' ? 'Removing' : 'Importing';
    this.importTitle.set(request.action === 'import' ? 'Importing Rules Library'
      : [operation + ' ' + sourceLabel, installedFile?.name ?? (request.action === 'homebrew' ? request.file?.name : undefined)].filter(Boolean).join(' · '));
    const estimate = await navigator.storage?.estimate();
    this.message.set(estimate?.quota ? `Available browser storage: ${this.mb(estimate.quota - (estimate.usage ?? 0))} MB. Importing…` : 'Importing…');
    await navigator.storage?.persist?.();
    this.worker = new Worker(new URL('./content.worker', import.meta.url), { type: 'module' });
    this.worker.onmessage = ({ data }) => {
      if (data.type === 'progress') this.progress.set(data.progress);
      else {
        this.importing.set(false);
        this.busy.set(false);
        this.diagnostics.set(data.diagnostics ?? data.revision?.diagnostics ?? []);
        if (data.type === 'complete') {
          this.homebrewMessages.set({});
          if (request.action === 'update-homebrew') this.homebrewMessages.set({ [request.fileId]: 'File updated to the latest contents at its URL.' });
          this.revision.set(data.revision);
          try { this.syncCompletedSelection(uid, request); }
          catch (error) {
            if (uid === this.accountSettings.gameDataAccount) this.accountSettings.error.set(String(error));
          }
          this.message.set(request.action === 'remove-homebrew' ? 'Selected file removed from this device. Saved characters were not changed.'
            : request.action === 'update-homebrew' ? 'Selected file updated. Saved characters were not changed.'
            : request.action === 'homebrew' ? `${request.profile === 'ua' ? 'Prerelease' : 'Homebrew'} file imported. Saved characters were not changed.` : 'Content imported. Saved characters were not changed.');
        } else {
          this.message.set(data.message);
          if (request.action === 'update-homebrew') {
            this.homebrewMessages.update(messages => ({ ...messages, [request.fileId]: data.message }));
          }
        }
        this.worker?.terminate(); this.worker = undefined;
        void this.refreshStorage();
      }
    };
    this.worker.onerror = () => {
      this.importing.set(false);
      if (request.action === 'update-homebrew') this.homebrewMessages.update(messages => ({ ...messages, [request.fileId]: 'The operation stopped. Please try again.' }));
      this.message.set('The background importer stopped unexpectedly. The previous revision remains active.');
      this.worker?.terminate(); this.worker = undefined;
      void this.recoverStoppedImport();
    };
    this.worker.postMessage(request);
    this.importing.set(true);
  }
  private syncCompletedSelection(uid: string | undefined, request: Exclude<ContentImportRequest, { action: 'cancel' | 'check-homebrew' }>) {
    const link = request.action === 'homebrew' && request.url
      ? { url: supplementUrl(request.url).href, profile: request.profile ?? 'brew' as const } : undefined;
    if (!uid || (request.action !== 'import' && !link)) return;
    this.accountSettings.changeGameData(uid, settings => {
      if (request.action === 'import') return { ...settings, source: request.source };
      return link ? { ...settings, supplements: [...settings.supplements, link] } : settings;
    });
  }
  cancel(): void { this.worker?.postMessage({ action: 'cancel' }); }
  async refreshStorage(): Promise<void> {
    try {
      this.cachedRevisions.set(await this.cache.revisions(this.namespace));
      this.storage.set(await navigator.storage?.estimate());
    } catch (error) { this.message.set(String(error)); }
  }
  private async recoverStoppedImport(): Promise<void> {
    try { await this.cache.recover(this.namespace); }
    catch (error) { this.message.set(String(error)); }
    await this.refreshStorage();
    this.busy.set(false);
  }
  async removeRevision(id: string): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.message.set('');
    this.cancelUpdateChecks();
    this.removal.set({ revisionId: id, phase: 'checking', records: 0 });
    try {
      await this.cache.deleteRevision(this.namespace, id, progress => this.removal.set({ ...progress, revisionId: id }));
      const selectedSource = await this.cache.savedSource(this.namespace) ?? this.revision()?.source ?? this.source;
      this.revision.set(await this.cache.active(this.namespace, selectedSource));
      this.message.set('Inactive revision removed. Installed content and character snapshots retained.');
      await this.refreshStorage();
    } catch (error) { this.message.set(String(error)); }
    finally { this.removal.set(null); this.busy.set(false); }
  }
  mb(bytes: number): string { return (bytes / 1024 / 1024).toFixed(1); }
  ngOnDestroy(): void {
    this.cancelUpdateChecks();
    // Let cancellation discard staging data before shutting down the worker.
    const worker = this.worker;
    if (worker) {
      worker.onmessage = ({ data }) => { if (data.type !== 'progress') worker.terminate(); };
      worker.postMessage({ action: 'cancel' });
    }
  }
}
