import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import { APP_RUNTIME_CONFIG } from '../app.tokens';
import { AccountService } from '../auth/account.service';
import { SourceBookFilterService } from '../editor/source-book-filter.service';
import { Theme, ThemeService } from '../services/theme.service';
import { AccountSettingsService } from './account-settings.service';
import { AccountSetting, acknowledgeSetting, validSetting } from './account-settings';
import { CloudSupplementLink, supplementLinkId } from './supplement-link-sync';
import { supplementLinkKey } from '../content/game-data-settings';
import { IndexedDbContentCache } from '../content/content-cache';
import { ADAPTER_VERSION, HomebrewFile, sourceIdentity } from '../content/content.model';

describe('Account settings synchronization', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); TestBed.resetTestingModule(); });
  it('reads the protected repository only for members and validates the response', async () => {
    let member = false;
    const user = { uid: 'member', getIdToken: async () => 'token' };
    TestBed.configureTestingModule({ providers: [
      { provide: APP_RUNTIME_CONFIG, useValue: { firebase: { databaseURL: 'https://test.invalid' } } },
      { provide: AccountService, useValue: { user: () => user, accessible: () => member } },
      { provide: ThemeService, useValue: { currentTheme: () => 'light-mc' } },
      { provide: SourceBookFilterService, useValue: { selected: () => [] } },
    ] });
    const service = TestBed.inject(AccountSettingsService);
    const preset = { owner: 'demo', repository: 'rules', branch: 'main', directory: 'data' };
    const request = vi.fn(async (url: string) => Response.json(url.includes('/config/') ? preset : {}));
    vi.stubGlobal('fetch', request);
    await expect(service.readDefaultSource()).resolves.toBeUndefined();
    expect(request).not.toHaveBeenCalled();
    member = true;
    await expect(service.readDefaultSource()).resolves.toEqual(preset);
    expect(request).toHaveBeenCalledWith('https://test.invalid/config/defaultSource.json?auth=token', expect.objectContaining({ cache: 'no-store' }));
    preset.directory = '../invalid';
    await expect(service.readDefaultSource()).rejects.toThrow(/directory/);
  });

  it('syncs theme and Source Books changes independently and isolates account preferences', async () => {
    localStorage.clear();
    // Other catalog tests may have already installed a fake library in IndexedDB.
    // Introduce the legacy library only at the migration step below.
    const savedSource = vi.spyOn(IndexedDbContentCache.prototype, 'savedSource').mockResolvedValue(undefined);
    const user = signal({ uid: 'alice', getIdToken: async () => 'token' });
    const currentTheme = signal<Theme>('light-mc');
    const selected = signal<string[]>([]);
    const remote: Record<string, Record<string, AccountSetting>> = { alice: {}, bob: {} };
    const linkRecords: Record<string, Record<string, CloudSupplementLink>> = { alice: {}, bob: {} };
    const writes: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: string, options: RequestInit) => {
      const url = new URL(input);
      const parts = url.pathname.split('/');
      const uid = parts[2];
      if (parts[4] === 'supplementLinks') {
        const id = parts[5].replace('.json', '');
        if (options.method === 'GET') return Response.json(linkRecords[uid][id] ?? null);
        const next = JSON.parse(String(options.body)) as CloudSupplementLink;
        if (next.revision !== (linkRecords[uid][id]?.revision ?? 0) + 1) return new Response(null, { status: 412 });
        linkRecords[uid][id] = next;
        writes.push(`${uid}/supplementLinks/${id}`);
        return new Response(null, { status: 204 });
      }
      if (options.method === 'PUT') {
        const key = parts[4].replace('.json', '');
        remote[uid][key] = JSON.parse(String(options.body));
        writes.push(`${uid}/${key}`);
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ ...remote[uid], supplementLinks: linkRecords[uid] }), { status: 200 });
    }));
    TestBed.configureTestingModule({ providers: [
      { provide: APP_RUNTIME_CONFIG, useValue: { firebase: { databaseURL: 'https://test.invalid' } } },
      { provide: AccountService, useValue: { user, accessible: () => true } },
      { provide: ThemeService, useValue: { currentTheme, setTheme: (value: Theme) => currentTheme.set(value) } },
      { provide: SourceBookFilterService, useValue: { selected, setSelection: (value: string[]) => selected.set(value) } },
    ] });
    const service = TestBed.inject(AccountSettingsService);
    TestBed.tick(); await service.sync();
    writes.length = 0;
    selected.set(['XPHB', 'PHB']);
    TestBed.tick(); await service.sync();
    expect(JSON.parse(remote['alice']['sourceBooks'].value)).toEqual(['PHB', 'XPHB']);
    expect(writes).not.toContain('alice/theme');
    currentTheme.set('dark-deepwater');
    TestBed.tick(); await service.sync();
    expect(JSON.parse(remote['alice']['theme'].value)).toBe('dark-deepwater');
    expect(service.pending()).toBe(0);
    const source = { owner: 'demo', repository: 'rules', branch: 'main', directory: 'data' };
    const link = { url: 'https://example.org/options.json', profile: 'ua' as const };
    expect(service.changeGameData('alice', () => ({ source, supplements: [link, link] }))).toBe(true);
    await service.sync();
    expect(JSON.parse(remote['alice']['rulesSource'].value)).toEqual(source);
    const id = await supplementLinkId(supplementLinkKey(link));
    expect(linkRecords['alice'][id]).toEqual({ ...link, deleted: false, revision: 1 });
    const another = { url: 'https://example.org/book.json', profile: 'brew' as const };
    const anotherId = await supplementLinkId(supplementLinkKey(another));
    // The local view has not pulled the other device's addition yet.
    linkRecords['alice'][anotherId] = { ...another, deleted: false, revision: 1 };
    writes.length = 0;
    service.changeGameData('alice', settings => ({ ...settings, source: { ...source, branch: 'revised' } }));
    await service.sync();
    expect(writes).toEqual(['alice/rulesSource']);
    expect(service.gameData()?.supplements).toEqual([link, another]);
    service.changeGameData('alice', settings => ({ ...settings, supplements: [another] }));
    await service.sync();
    expect(linkRecords['alice'][id]).toEqual({ ...link, deleted: true, revision: 2 });
    expect(linkRecords['alice'][anotherId].revision).toBe(1);
    selected.set([]); TestBed.tick(); await service.sync();
    expect(remote['alice']['sourceBooks'].value).toBe('[]');
    user.set({ uid: 'bob', getIdToken: async () => 'token' });
    TestBed.tick(); await service.sync();
    expect(currentTheme()).toBe('dark-mc');
    expect(selected()).toEqual(['XDMG', 'XMM', 'XPHB']);
    expect(remote['bob']).toEqual({});
    expect(service.gameData()).toBeUndefined();
    expect(service.changeGameData('alice', () => ({ supplements: [] }))).toBe(false);
    remote['bob']['sourceBooks'] = { value: '["HB"]', mutationId: crypto.randomUUID() };
    await service.sync();
    expect(selected()).toEqual(['HB']);
    user.set({ uid: 'alice', getIdToken: async () => 'token' });
    TestBed.tick(); await service.sync();
    expect(currentTheme()).toBe('dark-deepwater');
    expect(selected()).toEqual([]);
    expect(service.gameData()).toEqual({ source: { ...source, branch: 'revised' }, supplements: [another] });

    vi.stubGlobal('indexedDB', {});
    const preexisting = { url: 'https://example.org/older.json', profile: 'brew' as const };
    const oldFile = { id: 'legacy', name: 'local.json', digest: 'digest', importedAt: '', sources: [], document: {} } satisfies HomebrewFile;
    savedSource.mockResolvedValue(source);
    const activeLibrary = vi.spyOn(IndexedDbContentCache.prototype, 'active').mockResolvedValue({
      id: 'legacy-library', namespace: 'development-local', source, sourceIdentity: sourceIdentity(source),
      commit: 'a'.repeat(40), adapterVersion: ADAPTER_VERSION, createdAt: '', status: 'ready',
      files: [], diagnostics: [], metrics: { bytes: 0, records: 0, elapsedMs: 0, mappedBytes: 0 },
      homebrewFiles: [{ ...oldFile, ...preexisting }, { ...oldFile, ...link }, oldFile],
    });
    await service.sync();
    expect(service.gameData()).toEqual({ source: { ...source, branch: 'revised' }, supplements: [another, preexisting] });
    expect(linkRecords['alice'][id]).toEqual({ ...link, deleted: true, revision: 2 });
    await service.sync();
    expect(activeLibrary).toHaveBeenCalledTimes(1);
  });

  it('validates settings and does not acknowledge a newer edit using an old response', () => {
    const old = { value: '[]', mutationId: crypto.randomUUID() };
    const current = { value: '["PHB"]', mutationId: crypto.randomUUID(), pending: true };
    const cache = { sourceBooks: current };
    acknowledgeSetting(cache, 'sourceBooks', old);
    expect(cache.sourceBooks.pending).toBe(true);
    acknowledgeSetting(cache, 'sourceBooks', current);
    expect(cache.sourceBooks.pending).toBe(false);
    expect(validSetting('sourceBooks', old)).toBe(true);
    expect(validSetting('sourceBooks', { ...old, value: '[1]' })).toBe(false);
    expect(validSetting('theme', { ...old, value: '"nonexistent-theme"' })).toBe(false);
    expect(validSetting('theme', { ...old, value: '"light-deepwater"' })).toBe(true);
    expect(validSetting('theme', { ...old, value: '"dark-deepwater"' })).toBe(true);
    expect(validSetting('rulesSource', { ...old, value: '{"owner":"demo","repository":"rules","branch":"main","directory":"../data"}' })).toBe(false);
    expect(validSetting('rulesSource', { ...old, value: '{"owner":"demo","repository":"rules","branch":"main","directory":"data"}' })).toBe(true);
  });
});

