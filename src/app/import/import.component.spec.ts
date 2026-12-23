import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { vi } from 'vitest';
import { CharacterAccessComponent } from './character-access.component';
import { ImportComponent } from './import.component';
import { CharacterLibraryService } from '../characters/character-library.service';
import { CharacterSharingService } from '../characters/character-sharing.service';

describe('Old-export import controls', () => {
  it('keeps normal import separate and retains conversion mode when overriding a conflict', async () => {
    const conflict = { success: false, error: { code: 'IMPORT_CONFLICT', message: 'Already imported' } };
    const library = { changed: signal(0), error: signal(''), migrationIssues: signal([]), storageBytes: signal(0),
      summaries: vi.fn().mockResolvedValue([]), importCharacterFromJson: vi.fn().mockResolvedValue(conflict),
      importLegacyCharacterFromJson: vi.fn().mockResolvedValue(conflict) };
    TestBed.configureTestingModule({ providers: [provideRouter([]),
      { provide: CharacterLibraryService, useValue: library }, { provide: CharacterSharingService, useValue: { available: () => false } }] });
    const fixture = TestBed.createComponent(ImportComponent);
    const component = fixture.componentInstance;
    const json = '{"character":{"name":"Legacy"}}';
    const file = { text: vi.fn().mockResolvedValue(json) };
    const event = { target: { files: [file], value: 'character.json' } } as unknown as Event;
    await component.onFile(event);
    expect(library.importCharacterFromJson).toHaveBeenCalledOnce();
    expect(library.importLegacyCharacterFromJson).not.toHaveBeenCalled();
    await component.onFile(event, true);
    expect(component.pendingImport()?.legacy).toBe(true);
    await component.confirmOverride();
    expect(library.importLegacyCharacterFromJson).toHaveBeenLastCalledWith(json, true);
    expect(library.importCharacterFromJson).toHaveBeenCalledOnce();
    expect(component.isConvertingLegacy()).toBe(false);
  });
});

describe('Character library loading indicators', () => {
  const character = { characterId: 'one', name: 'Test character', level: 3, description: '', lastModified: 0, size: 100, version: 1 };
  function setup(summaries = vi.fn().mockResolvedValue([character]), routes: Parameters<typeof provideRouter>[0] = []) {
    const library = { changed: signal(0), error: signal(''), migrationIssues: signal([]), storageBytes: signal(0), summaries };
    TestBed.configureTestingModule({ providers: [provideRouter(routes),
      { provide: CharacterLibraryService, useValue: library }, { provide: CharacterSharingService, useValue: { available: () => false } }] });
    const fixture = TestBed.createComponent(ImportComponent);
    fixture.detectChanges();
    return { fixture, component: fixture.componentInstance, library, router: TestBed.inject(Router) };
  }

  it('keeps one navigation link per library and offers setup only when needed', () => {
    const { fixture, component } = setup();
    const root: HTMLElement = fixture.nativeElement;
    component.gameDataStatus.set('ready');
    fixture.detectChanges();
    expect(root.querySelectorAll('a[href="/compendium"]')).toHaveLength(1);
    expect(root.querySelectorAll('a[href="/content"]')).toHaveLength(1);
    for (const status of ['missing', 'outdated'] as const) {
      component.gameDataStatus.set(status);
      fixture.detectChanges();
      expect(root.querySelector('.home-screen a[href="/content"]')?.textContent)
        .toContain(status === 'missing' ? 'Import Game Data' : 'Update Game Data');
    }
  });

  it('keeps manual creation available and starts the wizard only for guided creation with game data', () => {
    const { fixture, component, router } = setup();
    const root: HTMLElement = fixture.nativeElement;
    const navigate = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    root.querySelector<HTMLButtonElement>('nav[aria-label="Character library actions"] button')!.click();
    component.gameDataStatus.set('missing');
    fixture.detectChanges();
    const dialog = root.querySelector<HTMLElement>('[role="dialog"][aria-label="Create Character"]')!;
    expect(dialog.querySelector('a[href="/characters/new"]')?.textContent).toContain('Manual Setup');
    const guided = dialog.querySelector<HTMLButtonElement>('button:not([aria-label])')!;
    for (const status of ['missing', 'outdated'] as const) {
      component.gameDataStatus.set(status);
      fixture.detectChanges();
      guided.click();
      expect(navigate).toHaveBeenLastCalledWith('/content');
    }
    component.gameDataStatus.set('ready');
    fixture.detectChanges();
    guided.click();
    expect(navigate).toHaveBeenLastCalledWith('/characters/new', { info: 'guided-setup' });
  });

  it('shows loading instead of an empty library until summaries arrive', async () => {
    let finish!: (value: typeof character[]) => void;
    const { fixture, component } = setup(vi.fn(() => new Promise<typeof character[]>(resolve => finish = resolve)));
    expect(fixture.nativeElement.textContent).toContain('Loading characters');
    expect(fixture.nativeElement.textContent).not.toContain('No saved characters');
    finish([character]); await fixture.whenStable(); fixture.detectChanges();
    expect(component.loadingCharacters()).toBe(false);
    expect(fixture.nativeElement.textContent).toContain('Test character');
    expect(fixture.nativeElement.textContent).not.toContain('Loading characters');
  });

  it('keeps the newest reload pending when an older request completes', async () => {
    let finishFirst!: (value: typeof character[]) => void, finishSecond!: (value: typeof character[]) => void;
    const summaries = vi.fn().mockImplementationOnce(() => new Promise(resolve => finishFirst = resolve))
      .mockImplementationOnce(() => new Promise(resolve => finishSecond = resolve));
    const { fixture, component } = setup(summaries);
    const reload = component.reload(); finishFirst([]); await fixture.whenStable();
    expect(component.loadingCharacters()).toBe(true);
    finishSecond([character]); await reload;
    expect(component.savedCharacters()).toEqual([character]); expect(component.loadingCharacters()).toBe(false);
  });

  it('shows the opening character, blocks duplicate clicks and recovers after navigation fails', async () => {
    const { fixture, component, router, library } = setup(); await fixture.whenStable();
    let fail!: (error: Error) => void;
    const navigate = vi.spyOn(router, 'navigate').mockImplementation(() => new Promise((_resolve, reject) => fail = reject));
    const opening = component.loadCharacter('one'); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="status"]').textContent).toContain('Opening character');
    const load = Array.from(fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>).find(button => button.textContent!.includes('Opening'))!;
    expect(load.disabled).toBe(true); expect(load.querySelector('app-ui-icon')).not.toBeNull();
    await component.loadCharacter('two'); expect(navigate).toHaveBeenCalledOnce();
    fail(new Error('Could not open')); await opening; fixture.detectChanges();
    expect(component.openingCharacter()).toBeNull(); expect(library.error()).toContain('Could not open');
    expect(load.disabled).toBe(false);
  });

  it('tracks editor-link navigation until its route guard finishes or cancels', async () => {
    let finish!: (allowed: boolean) => void;
    const guard = new Promise<boolean>(resolve => finish = resolve);
    const { fixture, component, router } = setup(undefined, [{ path: 'characters/:id/edit', component: ImportComponent, canActivate: [() => guard] }]);
    await fixture.whenStable();
    const navigation = router.navigateByUrl('/characters/one/edit');
    await vi.waitFor(() => expect(component.openingCharacter()).not.toBeNull()); fixture.detectChanges();
    expect(component.openingCharacter()).toEqual({ id: 'one', editing: true });
    const edit = fixture.nativeElement.querySelector('a[aria-disabled="true"]');
    expect(edit.textContent).toContain('Opening');
    finish(false); await navigation; await fixture.whenStable();
    expect(component.openingCharacter()).toBeNull();
  });
});

describe('Shared character cards', () => {
  function setup() {
    const entry = {
      ownerUid: 'owner', characterId: 'hero',
      summary: { name: 'Shared Hero', level: 4, description: '', lastModified: Date.now(), version: 1 },
      access: { role: 'view', ownerName: 'Owner' },
    };
    const sharing = {
      available: () => true, changed: signal(0), syncCompleted: signal(0),
      sharedCharacters: vi.fn().mockResolvedValue([entry]), grantCounts: vi.fn().mockResolvedValue({}),
      leave: vi.fn().mockResolvedValue(undefined), open: vi.fn().mockResolvedValue({ record: { sheet: { character: { name: 'Shared Hero' } } } }),
    };
    const library = { changed: signal(0), error: signal(''), migrationIssues: signal([]), storageBytes: signal(0),
      summaries: vi.fn().mockResolvedValue([]), delete: vi.fn(), duplicate: vi.fn().mockResolvedValue(undefined) };
    TestBed.configureTestingModule({ providers: [provideRouter([]),
      { provide: CharacterLibraryService, useValue: library }, { provide: CharacterSharingService, useValue: sharing }] });
    const fixture = TestBed.createComponent(ImportComponent);
    const root: HTMLElement = fixture.nativeElement;
    const card = () => root.querySelector('.character-card');
    const render = async () => {
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    return { entry, sharing, library, root, card, render };
  }

  it('updates roles and removes revoked shares after sync on the same page', async () => {
    const { entry, sharing, card, render } = setup();
    await render();
    expect(card()?.textContent).toContain('Shared Hero');
    expect(card()?.querySelector('a[href$="/edit"]')).toBeNull();

    sharing.sharedCharacters.mockResolvedValue([{ ...entry, access: { ...entry.access, role: 'edit' } }]);
    sharing.syncCompleted.update(count => count + 1);
    await render();
    expect(card()?.querySelector('a[href$="/edit"]')?.textContent).toContain('Edit');

    sharing.sharedCharacters.mockResolvedValue([]);
    sharing.syncCompleted.update(count => count + 1);
    await render();
    expect(card()).toBeNull();
  });

  it('lets a view-only recipient create an independent copy', async () => {
    const { sharing, library, root, card, render } = setup();
    await render();
    expect(card()?.querySelector('a[href$="/edit"]')).toBeNull();
    [...card()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Copy')!.click();
    await render();
    const dialog = root.querySelector('[role="dialog"]')!;
    expect(dialog.querySelector('input')?.value).toBe('Shared Hero (Copy)');
    (dialog.querySelector('button[type="submit"]') as HTMLButtonElement).click();
    await render();
    expect(sharing.open).toHaveBeenCalledWith(expect.objectContaining({ ownerUid: 'owner', characterId: 'hero' }));
    expect(library.duplicate).toHaveBeenCalledWith({ character: { name: 'Shared Hero' } }, 'Shared Hero (Copy)');
    expect(sharing.leave).not.toHaveBeenCalled();
    await vi.waitFor(async () => {
      await render();
      expect(root.textContent).toContain('was added to Your Characters');
      expect(root.querySelector('[role="dialog"]')).toBeNull();
    });
  });

  it('confirms Remove and ends the share without deleting a character', async () => {
    const { sharing, library, root, card, render } = setup();
    await render();
    [...card()!.querySelectorAll('button')].find(button => button.textContent?.trim() === 'Remove')!.click();
    await render();
    expect(root.querySelector('[role="alertdialog"] h2')?.textContent).toContain('Remove Shared Hero');
    sharing.leave.mockImplementation(async () => { sharing.sharedCharacters.mockResolvedValue([]); });
    root.querySelector<HTMLButtonElement>('[role="alertdialog"] .remove-button')?.click();
    await render();
    expect(sharing.leave).toHaveBeenCalledWith({ ownerUid: 'owner', characterId: 'hero' });
    expect(library.delete).not.toHaveBeenCalled();
    expect(card()).toBeNull();
  });
});

describe('Manage Access', () => {
  it('updates an open dialog after sync when an invitation is accepted', async () => {
    const syncCompleted = signal(0);
    const invitations = vi.fn().mockResolvedValue([{ code: 'BBBBBBBBBBBBBBBB', role: 'view', expiresAt: Date.now() + 60_000 }]);
    const grants = vi.fn().mockResolvedValue({});
    TestBed.configureTestingModule({ providers: [{
      provide: CharacterSharingService,
      useValue: { syncCompleted, changed: signal(0), invitations, grants },
    }] });
    const fixture = TestBed.createComponent(CharacterAccessComponent);
    fixture.componentRef.setInput('characterId', 'hero');
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('BBBB-BBBB-BBBB-BBBB');
    });

    invitations.mockResolvedValue([{ code: 'BBBBBBBBBBBBBBBB', claimedBy: 'bob', expiresAt: Date.now() + 60_000 }]);
    grants.mockResolvedValue({ bob: { recipientName: 'Bob', role: 'view' } });
    syncCompleted.update(value => value + 1);
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(fixture.nativeElement.textContent).toContain('Bob');
      expect(fixture.nativeElement.textContent).not.toContain('BBBB-BBBB-BBBB-BBBB');
    });
  });
});
