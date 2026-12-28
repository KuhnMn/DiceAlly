import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { deferred } from '../deferred.testing';
import { BastionsEditorComponent } from './bastions-editor.component';
import { MonstersEditorComponent } from './monsters-editor.component';
import { CatalogDialogComponent } from './catalog-dialog.component';
import { FeaturesEditorComponent } from './features-editor.component';
import { SpellsEditorComponent } from './spells-editor.component';
import { emptyBasicCharacter } from './basic-info';
import { IndexedDbContentCache } from '../content/content-cache';
import { mapContent } from '../content/content-adapter';
import { ADAPTER_VERSION, DEFAULT_CONTENT_SOURCE, ImportRevision, sourceIdentity } from '../content/content.model';

describe('Creator catalog dialogs', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideRouter([])] }));

  it('waits for the add dialog even when changing feature and companion types', async () => {
    const lookup = vi.spyOn(IndexedDbContentCache.prototype, 'savedSource');
    const features = TestBed.createComponent(FeaturesEditorComponent);
    const companions = TestBed.createComponent(MonstersEditorComponent);
    const facilities = TestBed.createComponent(BastionsEditorComponent);
    for (const fixture of [features, companions, facilities]) {
      fixture.componentRef.setInput('sheet', emptyBasicCharacter());
    }
    await features.whenStable();
    features.componentInstance.setType('FEAT');
    companions.componentInstance.setType('object');
    expect(lookup).not.toHaveBeenCalled();
    lookup.mockRestore();
  });

  it('shows loading immediately, shares a pending spell lookup and reloads after closed filter changes', async () => {
    const source = deferred<undefined>();
    const savedSource = vi.spyOn(IndexedDbContentCache.prototype, 'savedSource').mockReturnValue(source.promise);
    const revisions = vi.spyOn(IndexedDbContentCache.prototype, 'revisions').mockResolvedValue([]);
    try {
      const fixture = TestBed.createComponent(SpellsEditorComponent);
      fixture.componentRef.setInput('sheet', emptyBasicCharacter());
      const editor = fixture.componentInstance;
      const lookup = vi.spyOn(editor, 'refreshContent');
      await fixture.whenStable();
      expect(lookup).not.toHaveBeenCalled();
      const pending = editor.openCatalog();
      fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
      const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
      expect(dialog.querySelector('header [role="status"]')?.textContent).toContain('Loading catalog');
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      fixture.detectChanges();
      expect(editor.catalogOpen()).toBe(false);
      editor.openCatalog();
      expect(lookup).toHaveBeenCalledOnce();
      editor.catalogOpen.set(false);
      editor.sourceBooks.setSelection(['PHB']);
      await fixture.whenStable();
      source.resolve(undefined); await pending;
      expect(editor.message()).toBe('');
      expect(lookup).toHaveBeenCalledOnce();
      await editor.openCatalog();
      expect(lookup).toHaveBeenCalledTimes(2);
      expect(editor.loading()).toBe(false);
      expect(editor.message()).toContain('Import content');
    } finally {
      savedSource.mockRestore(); revisions.mockRestore();
    }
  });

  it('keeps the spell search and draft intact when closing configuration help', async () => {
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    const sheet = emptyBasicCharacter();
    fixture.componentRef.setInput('sheet', sheet);
    await fixture.whenStable();
    const editor = fixture.componentInstance;
    editor.listSearch = 'Flare';
    const before = JSON.stringify(sheet);
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('app-configuration-help button')!.click();
    await fixture.whenStable();
    const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!;
    expect(dialog.textContent).toContain('Available spells');
    expect(editor.catalogOpen()).toBe(false);
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await fixture.whenStable();
    expect(root.querySelector('[role="dialog"]')).toBeNull();
    expect(editor.listSearch).toBe('Flare');
    expect(JSON.stringify(sheet)).toBe(before);
  });

  it('opens the feature catalog separately, retains edits and filters, and closes on Escape', async () => {
    const fixture = TestBed.createComponent(FeaturesEditorComponent);
    const sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Fighter', isGeneralFeatureSource: true }];
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance;
    editor.sourceFilter = 'Fighter'; editor.search = 'training';
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('input[name="feature-search"]')).toBeNull();
    const trigger = fixture.nativeElement.querySelector('.list-heading > button[aria-haspopup="dialog"]') as HTMLButtonElement;
    trigger.focus(); trigger.click(); await fixture.whenStable();
    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.getAttribute('aria-label')).toBe('Add Features');
    expect(document.body.style.overflow).toBe('hidden');
    expect(editor.targetSource).toBe('Fighter');
    expect(dialog.querySelector('input[name="feature-search"]')).not.toBeNull();
    editor.customName = 'Training'; editor.addCustom(); fixture.detectChanges();
    expect(sheet.features![0].featureSourceName).toBe('Fighter');
    expect(dialog.textContent).toContain('1 added this visit');
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.style.overflow).not.toBe('hidden');
    expect(sheet.features).toHaveLength(1); expect(editor.search).toBe('training');
    expect(fixture.nativeElement.textContent).toContain('Training');
  });

  it('keeps spell multi-selection when returning to the character and reopening the catalog', async () => {
    localStorage.setItem('ally-creator-source-books', '[]');
    const cache = new IndexedDbContentCache();
    const source = { ...DEFAULT_CONTENT_SOURCE, owner: 'catalog-dialog-test' };
    const revision: ImportRevision = { id: crypto.randomUUID(), namespace: 'development-local', source,
      sourceIdentity: sourceIdentity(source), commit: 'a'.repeat(40), adapterVersion: ADAPTER_VERSION,
      status: 'staging', createdAt: new Date().toISOString(), files: [], diagnostics: [],
      metrics: { bytes: 0, records: 3, mappedBytes: 0, elapsedMs: 0 } };
    const records = mapContent({ spell: [0, 1, 9].map(level => ({ name: `Shield ${level}`, source: 'TEST', level,
      classes: { fromClassList: [{ name: 'Wizard', source: 'TEST' }, { name: 'Artificer', source: 'TEST' }] } })) }, 'dialog-spells.json').records;
    await cache.stage(revision); await cache.put(revision.id, records); await cache.activate(revision);
    await cache.saveSource('development-local', source);
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    fixture.componentRef.setInput('sheet', emptyBasicCharacter()); await fixture.whenStable();
    const editor = fixture.componentInstance;
    const load = vi.spyOn(editor, 'refreshContent');
    editor.filter = { search: 'shield', classes: ['Wizard', 'Artificer'], levels: [0, 1, 9] };
    const trigger = fixture.nativeElement.querySelector('.list-heading > button[aria-haspopup="dialog"]') as HTMLButtonElement;
    trigger.click(); await fixture.whenStable();
    await load.mock.results[0].value;
    expect(editor.total()).toBe(3);
    expect(fixture.nativeElement.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe('Add Spells');
    const close = Array.from(fixture.nativeElement.querySelectorAll('[role="dialog"] button'))
      .find(button => (button as HTMLElement).textContent?.trim() === 'Close') as HTMLButtonElement;
    close.click(); await fixture.whenStable(); trigger.click(); await fixture.whenStable();
    expect(load).toHaveBeenCalledOnce();
    expect(editor.filter).toEqual({ search: 'shield', classes: ['Wizard', 'Artificer'], levels: [0, 1, 9] });
  });

  it('prevents implicit form submission and guards closing during a bulk addition', async () => {
    const fixture = TestBed.createComponent(CatalogDialogComponent);
    fixture.componentRef.setInput('title', 'Add Spells'); await fixture.whenStable();
    const dialog = fixture.componentInstance; const closed = vi.fn(); dialog.closed.subscribe(closed);
    const input = document.createElement('input'); fixture.nativeElement.querySelector('.catalog-body').append(input);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }); input.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    fixture.componentRef.setInput('closeDisabled', true); fixture.detectChanges();
    dialog.keydown(new KeyboardEvent('keydown', { key: 'Escape' })); expect(closed).not.toHaveBeenCalled();
    fixture.componentRef.setInput('closeDisabled', false); fixture.detectChanges(); dialog.close();
    expect(closed).toHaveBeenCalledOnce(); fixture.destroy();
    expect(document.body.style.overflow).not.toBe('hidden');
  });
});
