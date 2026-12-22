import { CONTENT_SCHEMA_ID } from './generated/schema-version';
import { ADAPTER_VERSION, DEFAULT_CONTENT_SOURCE, HomebrewFile, ImportRevision, sourceIdentity } from './content.model';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, vi } from 'vitest';
import { ContentImportComponent } from './content-import.component';
import { ContentImportStatusComponent } from './content-import-status.component';
import { IndexedDbContentCache, RevisionRemovalProgress } from './content-cache';
import { AccountSettingsService } from '../settings/account-settings.service';
import { APP_RUNTIME_CONFIG } from '../app.tokens';
import { signal } from '@angular/core';
import { GameDataSettings } from './game-data-settings';

describe('Inactive revision cleanup feedback', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  async function setup(gameData?: () => GameDataSettings | undefined, uid?: string) {
    vi.spyOn(IndexedDbContentCache.prototype, 'savedSource').mockResolvedValue(undefined);
    vi.spyOn(IndexedDbContentCache.prototype, 'recover').mockResolvedValue(0);
    vi.spyOn(IndexedDbContentCache.prototype, 'active').mockResolvedValue(undefined);
    vi.spyOn(IndexedDbContentCache.prototype, 'revisions').mockResolvedValue([]);
    TestBed.configureTestingModule({ providers: [provideRouter([]), { provide: APP_RUNTIME_CONFIG, useValue: {} }] });
    if (gameData) vi.spyOn(TestBed.inject(AccountSettingsService), 'gameData').mockImplementation(gameData);
    if (uid) vi.spyOn(TestBed.inject(AccountSettingsService), 'gameDataAccount', 'get').mockReturnValue(uid);
    const fixture = TestBed.createComponent(ContentImportComponent);
    fixture.detectChanges(); await fixture.whenStable();
    await fixture.componentInstance.ngOnInit();
    return { fixture, component: fixture.componentInstance };
  }

  it('prefills only a blank repository and preserves saved and manually entered values', async () => {
    const data = signal<GameDataSettings>({ supplements: [] });
    const { component } = await setup(data, 'alice');
    const read = vi.spyOn(TestBed.inject(AccountSettingsService), 'readDefaultSource').mockResolvedValue(DEFAULT_CONTENT_SOURCE);
    await component.ngOnInit();
    expect(component.source).toEqual(DEFAULT_CONTENT_SOURCE);
    expect(data().source).toBeUndefined();
    component.source = { ...component.source, owner: 'manual' };
    await component.ngOnInit();
    expect(component.source.owner).toBe('manual');
    data.set({ source: { ...DEFAULT_CONTENT_SOURCE, owner: 'saved' }, supplements: [] });
    TestBed.tick();
    await component.ngOnInit();
    expect(component.source.owner).toBe('saved');
    expect(read).toHaveBeenCalledTimes(1);
  });

  it('keeps manual entry available on a denied preset and ignores late replies after edits', async () => {
    const { component, fixture } = await setup(signal({ supplements: [] }), 'alice');
    const read = vi.spyOn(TestBed.inject(AccountSettingsService), 'readDefaultSource').mockRejectedValue(new Error('denied'));
    await component.ngOnInit();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#rules-library details').open).toBe(true);
    expect(component.source.owner).toBe('');
    read.mockImplementation(async () => {
      component.source.owner = 'mine';
      return DEFAULT_CONTENT_SOURCE;
    });
    await component.ngOnInit();
    expect(component.source.owner).toBe('mine');
  });

  it('shows nonblocking warnings with their file and source field path', async () => {
    const {fixture, component} = await setup();
    component.diagnostics.set([{severity: 'warning', code: 'schema-metadata', file: 'spells/test.json', path: '/spell/0/miscTags', message: 'Unknown optional metadata tag. Stored unchanged.'}]);
    fixture.detectChanges();
    expect(component.hasImportErrors()).toBe(false);
    const details = [...fixture.nativeElement.querySelectorAll('details')].find((element: unknown) => (element as HTMLElement).textContent?.includes('Import Diagnostics')) as HTMLDetailsElement;
    expect(details.querySelector('summary')?.textContent).toContain('Warnings');
    expect(details.textContent).toContain('/spell/0/miscTags'); expect(details.textContent).toContain('spells/test.json');
    expect(details.querySelector('.text-error')).toBeNull();
  });

  it('shows cleanup phases and record count, then clears the activity after completion', async () => {
    let progress!: (value: RevisionRemovalProgress) => void;
    let finish!: () => void;
    vi.spyOn(IndexedDbContentCache.prototype, 'deleteRevision').mockImplementation((_namespace, _id, report) => {
      progress = report!;
      return new Promise<void>(resolve => { finish = resolve; });
    });
    const { fixture, component } = await setup();
    const pending = component.removeRevision('old-revision');
    fixture.detectChanges();
    expect(component.busy()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Preparing to remove');
    progress({ phase: 'deleting', records: 22000 }); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(`${(22000).toLocaleString()} imported records`);
    expect(fixture.nativeElement.querySelector('progress[aria-label="Removing inactive revision"]')).not.toBeNull();
    progress({ phase: 'complete', records: 22000 }); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Updating storage totals');
    finish(); await pending; fixture.detectChanges();
    expect(component.busy()).toBe(false);
    expect(component.removal()).toBeNull();
    expect(fixture.nativeElement.querySelector('progress[aria-label="Removing inactive revision"]')).toBeNull();
    expect(component.message()).toContain('Inactive revision removed');
  });

  it('clears the activity and reports a failed cleanup', async () => {
    vi.spyOn(IndexedDbContentCache.prototype, 'deleteRevision').mockRejectedValue(new Error('Cleanup failed'));
    const { component } = await setup();
    await component.removeRevision('old-revision');
    expect(component.removal()).toBeNull();
    expect(component.busy()).toBe(false);
    expect(component.message()).toContain('Cleanup failed');
  });
  class FakeWorker {
    static instances: FakeWorker[] = [];
    postMessage = vi.fn();
    terminate = vi.fn();
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: (() => void) | null = null;
    constructor() { FakeWorker.instances.push(this); }
    receive(data: unknown) { this.onmessage?.({ data } as MessageEvent); }
  }
  async function installedHomebrew(gameData?: () => GameDataSettings | undefined, uid?: string) {
    const result = await setup(gameData, uid);
    const file: HomebrewFile = { id: 'remote', name: 'brew.json', url: 'https://example.org/brew.json', digest: 'old', importedAt: '', sources: ['BREW'], document: {} };
    const base: ImportRevision = { id: 'base', namespace: 'development-local', source: DEFAULT_CONTENT_SOURCE,
      sourceIdentity: sourceIdentity(DEFAULT_CONTENT_SOURCE), commit: 'a'.repeat(40), adapterVersion: ADAPTER_VERSION, schemaSnapshot: CONTENT_SCHEMA_ID, status: 'ready',
      createdAt: '', files: [], diagnostics: [], metrics: { bytes: 0, records: 1, mappedBytes: 0, elapsedMs: 0 },
      homebrewFiles: [file, { ...file, id: 'local', name: 'local.json', url: undefined }] };
    result.component.revision.set(base);
    result.component.source = { ...base.source };
    vi.mocked(IndexedDbContentCache.prototype.active).mockResolvedValue(base);
    vi.mocked(IndexedDbContentCache.prototype.savedSource).mockResolvedValue(base.source);
    FakeWorker.instances = []; vi.stubGlobal('Worker', FakeWorker);
    result.fixture.detectChanges();
    return { ...result, base, file };
  }
  it('keeps the previous library selected when importing a different source fails', async () => {
    const { component, base } = await installedHomebrew();
    const target = { ...base.source, branch: 'alternative' };
    const save = vi.spyOn(IndexedDbContentCache.prototype, 'saveSource').mockResolvedValue();
    vi.mocked(IndexedDbContentCache.prototype.active).mockImplementation(async (_namespace, source) =>
      source.branch === base.source.branch ? base : undefined);
    component.source = target;
    await component.start();
    expect(FakeWorker.instances[0].postMessage).toHaveBeenCalledWith(expect.objectContaining({ action: 'import', source: target }));
    expect(component.revision()).toBe(base);
    FakeWorker.instances[0].receive({ type: 'error', message: 'Import failed' });
    expect(component.revision()).toBe(base);
    expect(save).not.toHaveBeenCalled();
  });
  it('shows synced URLs in the matching library and starts imports only when requested', async () => {
    const gameData = signal<GameDataSettings | undefined>(undefined);
    const { fixture, component, base, file } = await installedHomebrew(gameData);
    const link = { url: 'https://example.org/playtest.json', profile: 'ua' as const };
    const installed = { url: file.url!, profile: 'brew' as const };
    gameData.set({ supplements: [installed, link] });
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('#homebrew-library .homebrew-entry')).toHaveLength(2);
    expect(root.querySelector('#homebrew-library')?.textContent).not.toContain('Import on This Device');
    expect(root.querySelector('#prerelease-library')?.textContent).toContain(link.url);
    expect(root.querySelector('[aria-label="Account supplement links"]')).toBeNull();
    expect(FakeWorker.instances).toHaveLength(0);
    await component.importSavedSupplement(link);
    expect(FakeWorker.instances[0].postMessage).toHaveBeenCalledWith(expect.objectContaining({
      action: 'homebrew', url: link.url, profile: 'ua',
    }));
    expect(component.revision()).toBe(base);
  });
  it('offers account link removal only after the device import is removed', async () => {
    const gameData = signal<GameDataSettings>({ supplements: [] });
    const { fixture, component, base, file } = await installedHomebrew(gameData, 'test-account');
    const account = TestBed.inject(AccountSettingsService);
    const change = vi.spyOn(account, 'changeGameData').mockImplementation((_uid, update) => {
      gameData.update(update);
      return true;
    });
    const link = { url: file.url!, profile: 'brew' as const };
    const root = fixture.nativeElement as HTMLElement;
    const row = () => root.querySelector('#homebrew-library .homebrew-entry')!;
    const click = (label: string) => {
      [...row().querySelectorAll('button')].find(button => button.textContent?.trim() === label)!.click();
      fixture.detectChanges();
    };

    fixture.detectChanges();
    expect(row().textContent).toContain('Installed on This Device Only');
    click('Save Link to Account');
    expect(gameData().supplements).toEqual([link]);
    expect(row().textContent).toContain('Link Saved to Account');
    expect(row().textContent).not.toContain('Remove Saved Link');
    change.mockClear();
    await component.removeHomebrew(file.id);
    fixture.detectChanges();
    expect(row().textContent).not.toContain('Remove Saved Link');
    const worker = FakeWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledWith(expect.objectContaining({ action: 'remove-homebrew', fileId: file.id }));
    worker.receive({ type: 'complete', revision: { ...base, homebrewFiles: [] } });
    fixture.detectChanges();
    expect(change).not.toHaveBeenCalled();
    expect(gameData().supplements).toEqual([link]);
    expect(row().textContent).toContain('Import on This Device');
    click('Remove Saved Link');
    expect(gameData().supplements).toEqual([]);
    expect(root.querySelector('#homebrew-library .homebrew-entry')).toBeNull();
  });
  it('shows separate diagnostic groups for same-name Homebrew and Prerelease packages', async () => {
    const { fixture, component } = await setup();
    component.diagnostics.set([
      { file: 'homebrew/a.json', fileName: 'options.json', severity: 'warning', message: 'Homebrew issue' },
      { file: 'homebrew/ua/b.json', fileName: 'options.json', severity: 'error', message: 'Playtest issue' },
    ]);
    fixture.detectChanges();
    const groups = fixture.nativeElement.querySelectorAll('.content-records details');
    expect(groups).toHaveLength(2);
    expect(groups[0].textContent).toContain('Prerelease');
    expect(groups[0].textContent).not.toContain('Homebrew issue');
    expect(groups[1].textContent).toContain('Homebrew issue');
  });
  it('routes prerelease uploads and URLs with their profile and groups installed files separately', async () => {
    const { fixture, component, base, file } = await installedHomebrew();
    vi.spyOn(IndexedDbContentCache.prototype, 'saveSource').mockResolvedValue(undefined);
    component.revision.set({ ...base, homebrewFiles: [...base.homebrewFiles!, { ...file, id: 'ua', name: 'playtest.json', profile: 'ua' }] });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('#prerelease-library').textContent).toContain('playtest.json');
    expect(fixture.nativeElement.querySelector('#homebrew-library').textContent).not.toContain('playtest.json');
    const upload = new File(['{}'], 'playtest.json', { type: 'application/json' });
    component.chooseHomebrew({ target: { files: [upload] } } as unknown as Event, 'ua');
    expect(component.homebrewFile).toBeUndefined();
    await component.startHomebrew('file', 'ua');
    expect(FakeWorker.instances.at(-1)?.postMessage).toHaveBeenCalledWith(expect.objectContaining({ action: 'homebrew', profile: 'ua', file: upload }));
    FakeWorker.instances.at(-1)!.receive({ type: 'progress', progress: {
      phase: 'validate', file: 'playtest.json', completed: 0, total: 0, records: 0, bytes: 2,
    } });
    fixture.detectChanges();
    expect(component.progress()?.file).toBe('playtest.json');
    FakeWorker.instances.at(-1)!.receive({ type: 'progress', progress: {
      phase: 'materialize', completed: 2, total: 5, unit: 'steps', step: 'Generating Magic Item Variants', records: 10, bytes: 2,
    } });
    const status = TestBed.createComponent(ContentImportStatusComponent);
    status.detectChanges();
    const bar = status.nativeElement.querySelector('progress[aria-label="Building Content"]') as HTMLProgressElement;
    expect([bar.value, bar.max]).toEqual([2, 5]);
    expect(status.nativeElement.textContent).toContain('Generating Magic Item Variants');
    FakeWorker.instances.at(-1)!.receive({ type: 'complete', revision: base });
    component.supplementInputs.ua.url = 'https://example.org/playtest.json';
    await component.startHomebrew('url', 'ua');
    expect(FakeWorker.instances.at(-1)?.postMessage).toHaveBeenCalledWith(expect.objectContaining({ profile: 'ua', url: 'https://example.org/playtest.json' }));
  });
  it('offers update and check only for saved URLs and explains local uploads', async () => {
    const { fixture } = await installedHomebrew();
    expect(fixture.nativeElement.querySelector('button[aria-label="Update brew.json"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('button[aria-label="Check for updates to brew.json"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('button[aria-label="Update local.json"]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Select the JSON file again to update it');
    const source = fixture.nativeElement.querySelector('.homebrew-source') as HTMLDetailsElement;
    expect(source.open).toBe(false); expect(source.textContent).toContain('https://example.org/brew.json');
    source.open = true; expect(source.open).toBe(true);
  });
  it.each(['current', 'available'])('checks for %s content without installing a revision', async state => {
    const { component, fixture, base, file } = await installedHomebrew();
    const before = structuredClone(base);
    component.message.set('Previous import status'); component.updateMessage.set('Rules status');
    component.diagnostics.set([{ severity: 'warning', file: 'previous.json', message: 'Keep this diagnostic' }]);
    await component.checkHomebrew(file.id);
    const worker = FakeWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledWith({ action: 'check-homebrew', namespace: 'development-local', source: base.source, fileId: file.id });
    expect(component.checkingHomebrewFiles().has(file.id)).toBe(true); expect(component.busy()).toBe(false);
    expect(component.importing()).toBe(false);
    fixture.detectChanges(); expect(fixture.nativeElement.querySelector('.import-status-bar progress')).toBeNull();
    await component.checkHomebrew(file.id);
    expect(FakeWorker.instances).toHaveLength(1);
    worker.receive({ type: 'homebrew-checked', fileId: file.id, state });
    expect(component.revision()).toBe(base); expect(base).toEqual(before);
    expect(component.homebrewMessages()[file.id]).toContain(state === 'current' ? 'is current' : 'available');
    expect(component.busy()).toBe(false); expect(component.checkingHomebrewFiles().has(file.id)).toBe(false);
    expect(worker.terminate).toHaveBeenCalled();
    expect(component.message()).toBe('Previous import status'); expect(component.updateMessage()).toBe('Rules status');
    expect(component.diagnostics()[0].message).toBe('Keep this diagnostic');
    expect(component.homebrewMessages()['local']).toBeUndefined();
  });
  it('updates the installed source and file rather than unsaved form inputs', async () => {
    const { component, base, file } = await installedHomebrew();
    component.source = { ...DEFAULT_CONTENT_SOURCE, owner: 'unsaved' }; component.homebrewUrl = 'https://other.org/wrong.json';
    await component.refreshHomebrew(file.id);
    const worker = FakeWorker.instances[0];
    expect(worker.postMessage).toHaveBeenCalledWith({ action: 'update-homebrew', namespace: 'development-local', source: base.source, fileId: file.id });
    const updated = { ...base, id: 'new-revision', homebrewFiles: [{ ...file, digest: 'new' }] };
    worker.receive({ type: 'complete', revision: updated });
    expect(component.revision()).toBe(updated); expect(component.message()).toContain('updated');
    expect(component.busy()).toBe(false);
  });
  it('keeps the installed revision on a failed check or update and permits a retry', async () => {
    const { component, base, file } = await installedHomebrew();
    await component.checkHomebrew(file.id);
    FakeWorker.instances[0].receive({ type: 'error', message: 'Download failed (404)' });
    expect(component.revision()).toBe(base); expect(component.homebrewMessages()[file.id]).toContain('404');
    expect(component.busy()).toBe(false);
    await component.refreshHomebrew(file.id);
    FakeWorker.instances[1].receive({ type: 'error', message: 'Invalid homebrew JSON' });
    expect(component.revision()).toBe(base); expect(component.homebrewMessages()[file.id]).toContain('Invalid');
    expect(component.busy()).toBe(false);
  });
  it('does not start workers for missing files or local uploads', async () => {
    const { component } = await installedHomebrew();
    await component.refreshHomebrew('local'); await component.checkHomebrew('missing');
    expect(FakeWorker.instances).toHaveLength(0); expect(component.busy()).toBe(false);
  });

  it('checks only the Rules Library without changing global progress or Homebrew status', async () => {
    const { component, fixture, base } = await installedHomebrew();
    let finish!: (response: Response) => void;
    const fetcher = vi.spyOn(globalThis, 'fetch').mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    const saveSource = vi.spyOn(IndexedDbContentCache.prototype, 'saveSource').mockResolvedValue();
    component.message.set('Previous import status'); component.homebrewMessages.set({ remote: 'Keep Homebrew status' });
    const pending = component.check();
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(component.checkingRules()).toBe(true); expect(component.busy()).toBe(false); expect(component.importing()).toBe(false);
    fixture.detectChanges(); expect(fixture.nativeElement.querySelector('.import-status-bar progress')).toBeNull();
    finish(new Response(JSON.stringify({ sha: base.commit }))); await pending;
    expect(component.updateMessage()).toContain('is current'); expect(component.checkingRules()).toBe(false);
    expect(component.message()).toBe('Previous import status'); expect(component.homebrewMessages()['remote']).toBe('Keep Homebrew status');
    expect(component.revision()).toBe(base); expect(saveSource).not.toHaveBeenCalled(); expect(FakeWorker.instances).toHaveLength(0);
  });
  it('keeps checks on different Homebrew entries independent, including worker failures', async () => {
    const { component, base, file } = await installedHomebrew();
    component.revision.set({ ...base, homebrewFiles: [file, { ...file, id: 'second', name: 'second.json', url: 'https://example.org/second.json' }] });
    component.homebrewMessages.set({ second: 'Previous status' });
    await component.checkHomebrew(file.id);
    expect(component.homebrewMessages()['second']).toBe('Previous status');
    await component.checkHomebrew('second');
    expect(FakeWorker.instances).toHaveLength(2); expect(component.busy()).toBe(false);
    FakeWorker.instances[0].receive({ type: 'homebrew-checked', fileId: file.id, state: 'available' });
    expect(component.homebrewMessages()[file.id]).toContain('available');
    expect(component.checkingHomebrewFiles().has('second')).toBe(true);
    FakeWorker.instances[1].onerror!();
    expect(component.homebrewMessages()['second']).toContain('stopped unexpectedly');
    expect(component.homebrewMessages()[file.id]).toContain('available'); expect(component.checkingHomebrewFiles().size).toBe(0);
    expect(component.message()).toBe(''); expect(component.importing()).toBe(false);
  });
  it('cancels read-only checks when installing and ignores their late replies', async () => {
    const { component, base, file } = await installedHomebrew();
    await component.checkHomebrew(file.id);
    const check = FakeWorker.instances[0];
    await component.refreshHomebrew(file.id);
    expect(check.terminate).toHaveBeenCalled(); expect(component.checkingHomebrewFiles().size).toBe(0);
    expect(component.importing()).toBe(true);
    check.receive({ type: 'homebrew-checked', fileId: file.id, state: 'available' });
    expect(component.homebrewMessages()[file.id]).toBe('Updating…');
    FakeWorker.instances[1].receive({ type: 'complete', revision: base });
    expect(component.busy()).toBe(false);
  });

});
