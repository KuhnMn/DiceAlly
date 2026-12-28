import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { vi } from 'vitest';
import { EDITOR_ROW_BATCH } from './editor-pages';
import { SpellsEditorComponent } from './spells-editor.component';
import { EntryAnnotationsComponent } from './entry-annotations.component';
import { emptyBasicCharacter, validateBasicInfo } from './basic-info';
import { IndexedDbCharacterRepository } from '../characters/indexeddb-character-repository';
import { IndexedDbContentCache } from '../content/content-cache';
import { mapContent } from '../content/content-adapter';
import { DEFAULT_CONTENT_SOURCE, ImportRevision, sourceIdentity } from '../content/content.model';
import { SpellEntryFull } from '../models/character.model';
import { SpellsPageComponent } from '../sheet/spells-page.component';
import { CharacterStore } from '../stores/character.store';
import { RestService } from '../services/rest.service';
import { SourceBookFilterService } from './source-book-filter.service';

async function catalog() {
  const source = { ...DEFAULT_CONTENT_SOURCE, owner: 'spell-editor-test' };
  const revision: ImportRevision = { id: crypto.randomUUID(), namespace: 'development-local', source,
    sourceIdentity: sourceIdentity(source), commit: 'b'.repeat(40), adapterVersion: 6, status: 'staging',
    createdAt: new Date().toISOString(), files: [], diagnostics: [], metrics: { bytes: 0, records: 44, elapsedMs: 0, mappedBytes: 0 } };
  const records = mapContent({ spell: [
    ...Array.from({ length: 40 }, (_, i) => ({ name: `Wizard ${String(i).padStart(2, '0')}`, source: 'TEST', level: i % 4, school: 'V', entries: ['Spell description'],
      classes: i % 2 ? { fromClassListVariant: [{ name: 'Wizard', source: 'TEST' }] } : { fromClassList: [{ name: 'Wizard', source: 'TEST' }] } })),
    { name: 'High spell', source: 'TEST', level: 4, school: 'V', classes: { fromClassList: [{ name: 'Wizard', source: 'TEST' }] } },
    { name: 'Bard only', source: 'TEST', level: 1, school: 'E', meta: { ritual: true },
      duration: [{ type: 'timed', duration: { type: 'minute', amount: 1 }, concentration: true }],
      classes: { fromClassList: [{ name: 'Bard', source: 'TEST' }] } },
    { name: 'Wizard 00', source: 'OTHER', level: 0, school: 'V', classes: [{ name: 'Wizard', source: 'OTHER' }] },
  ] }, 'synthetic-spells.json').records;
  const cache = new IndexedDbContentCache();
  await cache.stage(revision); await cache.put(revision.id, records); await cache.activate(revision);
  await cache.saveSource('development-local', source);
  return { cache, revision, records };
}

describe('Spell creator and playing sheet', () => {
  beforeEach(() => {
    localStorage.setItem('ally-creator-source-books', '[]');
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
  });

  it('grows near the viewport and restarts at one batch after filters or search change', () => {
    let intersect: () => void = () => { throw new Error('Missing scroll observer'); };
    vi.stubGlobal('IntersectionObserver', class {
      constructor(private readonly callback: (entries: { isIntersecting: boolean }[]) => void) {}
      observe() { intersect = () => this.callback([{ isIntersecting: true }]); }
      disconnect() {}
    });
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    try {
      const sheet = emptyBasicCharacter();
      sheet.spells = Array.from({ length: EDITOR_ROW_BATCH * 3 }, (_, i) => ({
        name: 'Spell ' + String(i).padStart(3, '0'), editorId: 'entry-' + i, listType: 'KNOWN',
      }));
      fixture.componentRef.setInput('sheet', sheet);
      fixture.detectChanges();
      const root = fixture.nativeElement as HTMLElement;
      const rows = () => root.querySelectorAll('#added-spells app-editor-entry-row');
      expect(rows()).toHaveLength(EDITOR_ROW_BATCH);
      intersect(); fixture.detectChanges();
      expect(rows()).toHaveLength(EDITOR_ROW_BATCH * 2);
      const level = root.querySelectorAll<HTMLButtonElement>('[aria-label="Spell levels"] button')[2];
      level.click(); fixture.detectChanges();
      expect(rows()).toHaveLength(0);
      level.click(); fixture.detectChanges();
      expect(rows()).toHaveLength(EDITOR_ROW_BATCH);
      expect(root.querySelector('#added-spells .list-count')!.textContent).toContain(String(sheet.spells.length));
      intersect(); fixture.detectChanges();
      const search = root.querySelector<HTMLInputElement>('[name="selected-spell-search"]')!;
      search.value = sheet.spells.at(-1)!.name;
      search.dispatchEvent(new Event('input')); fixture.detectChanges();
      expect(rows()).toHaveLength(1);
      expect(rows()[0].textContent).toContain(search.value);
      search.value = '';
      search.dispatchEvent(new Event('input')); fixture.detectChanges();
      expect(rows()).toHaveLength(EDITOR_ROW_BATCH);
    } finally {
      fixture.destroy();
      vi.unstubAllGlobals();
    }
  });

  it('applies catalog filter clicks immediately and cancels pending typed searches', async () => {
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    fixture.componentRef.setInput('sheet', emptyBasicCharacter());
    await fixture.whenStable();
    const editor = fixture.componentInstance;
    editor.revision.set({ id: 'testing' } as ImportRevision);
    const lookup = vi.spyOn(IndexedDbContentCache.prototype, 'searchCategory').mockResolvedValue({ records: [], total: 0 });
    try {
      editor.filter.search = 'Light';
      editor.searchChanged();
      expect(lookup).not.toHaveBeenCalled();
      editor.offset = editor.pageSize;
      editor.filter.levels = [0];
      const result = editor.filterChanged();
      expect(lookup).toHaveBeenCalledOnce();
      expect(lookup.mock.calls[0].slice(2, 4)).toEqual(['Light', 0]);
      await result;
      expect(editor.loading()).toBe(false);
    } finally {
      lookup.mockRestore();
    }
  });

  it('shows complete spell rules in the creator without play controls or annotations', () => {
    const sheet = emptyBasicCharacter();
    const spell: SpellEntryFull = { name: 'Test Spell', source: 'TEST', listType: 'KNOWN',
      entity: { name: 'Test Spell', source: 'TEST', level: 1, school: 'V', time: [{ number: 1, unit: 'action' }],
        range: { type: 'point', distance: { type: 'self' } }, duration: [{ type: 'instant' }],
        components: { m: { text: 'a silver thread', cost: 100, consume: true } },
        entries: ['Spell rules'], entriesHigherLevel: [{ type: 'entries', name: 'At Higher Levels', entries: ['Higher-level rules'] }] },
      notes: [{ tag: 'Private note', notes: ['Private note text'] }] };
    sheet.spells = [spell];
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    fixture.componentRef.setInput('sheet', sheet);
    fixture.componentInstance.toggle(spell);
    fixture.detectChanges();
    const row = fixture.nativeElement.querySelector('app-editor-entry-row') as HTMLElement;
    expect(row.textContent).not.toMatch(/Time:|Range:|Components:|Duration:/);
    row.querySelector<HTMLButtonElement>('app-description-dialog button')!.click();
    fixture.detectChanges();
    const dialog = fixture.nativeElement.querySelector('app-description-dialog dialog') as HTMLDialogElement;
    for (const text of ['Casting Time', 'Range', 'Components', 'Duration', 'silver thread', '1 gp', 'Consumed', 'Spell rules', 'Higher-level rules']) {
      expect(dialog.textContent).toContain(text);
    }
    expect(dialog.textContent).not.toContain('Private note');
    expect(dialog.querySelector('app-spell-cast-control, app-feature-uses, app-feature-notes')).toBeNull();
  });

  it('hides all memberships of a spell while keeping another casting source independent and the editor row available', async () => {
    const sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Wizard', isSpellcastingSource: true, useSpellbook: true }];
    sheet.spells = ['KNOWN', 'PREPARED', 'SPELLBOOK'].map(listType => ({ name: 'Shared Spell', castingSourceName: 'Wizard', listType }));
    sheet.spells.push({ name: 'Shared Spell', castingSourceName: 'Bard', listType: 'KNOWN' });
    const fixture = TestBed.createComponent(SpellsEditorComponent); fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    fixture.componentInstance.toggle(sheet.spells[0]); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    const hide = fixture.nativeElement.querySelector('[aria-label="Hide in viewer"]') as HTMLButtonElement;
    expect(hide).not.toBeNull(); hide.click(); fixture.detectChanges();
    expect(sheet.spells.slice(0, 3).every(spell => spell.hidden)).toBe(true);
    expect(sheet.spells[3].hidden).toBeUndefined();
    expect(fixture.nativeElement.textContent).toContain('Shared Spell');
    fixture.nativeElement.querySelector('[aria-label="Show in viewer"]').click(); fixture.detectChanges();
    expect(sheet.spells.every(spell => !spell.hidden)).toBe(true);
  });

  it('indexes membership lookups once for large lists and refreshes after in-place edits', () => {
    const fixture = TestBed.createComponent(SpellsEditorComponent), sheet = emptyBasicCharacter();
    let nameReads = 0;
    sheet.spells = Array.from({ length: 300 }, (_, index) => ['KNOWN', 'PREPARED', 'SPELLBOOK'].map(listType => ({
      get name() { nameReads++; return `Spell ${index}`; }, source: 'TEST', castingSourceName: 'Wizard', listType,
    }))).flat();
    fixture.componentRef.setInput('sheet', sheet);
    const editor = fixture.componentInstance;
    for (const spell of sheet.spells) {
      expect(editor.hasList(spell, 'PREPARED')).toBe(true);
      expect(editor.hasList(spell, 'SPELLBOOK')).toBe(true);
      expect(editor.preparedEntry(spell)?.listType).toBe('PREPARED');
    }
    // A full-list scan per button grows quadratically; these lookups stay linear.
    expect(nameReads).toBeLessThan(sheet.spells.length * 10);
    const known = sheet.spells[0];
    sheet.spells[1].listType = 'SPELLBOOK';
    editor.ngDoCheck();
    expect(editor.hasList(known, 'PREPARED')).toBe(false);
    expect(editor.preparedEntry(known)).toBeUndefined();
    expect(editor.managedSpells).toHaveLength(300);
    editor.addToList(known, 'PREPARED');
    expect(editor.hasList(known, 'PREPARED')).toBe(true);
  });

  it('requires an existing casting source for individual, custom and bulk additions', async () => {
    const data = await catalog(), fixture = TestBed.createComponent(SpellsEditorComponent), sheet = emptyBasicCharacter();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; await editor.refreshContent();
    const record = data.records[0]; editor.customName = 'Custom';
    editor.add(record); editor.addCustom(); await editor.addMatching();
    expect(sheet.spells ?? []).toHaveLength(0);
    sheet.character!.featureSources = [{ name: 'Wizard', isSpellcastingSource: true }, { name: 'General', isGeneralFeatureSource: true }];
    for (const source of ['', 'Missing', 'General']) {
      editor.selectedSource = source; editor.add(record); editor.addCustom(); await editor.addMatching();
      expect(sheet.spells ?? []).toHaveLength(0);
    }
    editor.selectedSource = 'Wizard'; editor.add(record); editor.addCustom();
    expect(sheet.spells).toHaveLength(2);
    expect(sheet.spells!.every(spell => spell.castingSourceName === 'Wizard')).toBe(true);
  });

  it('toggles preparation and spellbook membership independently per source and confirms removal of annotations', async () => {
    const fixture = TestBed.createComponent(SpellsEditorComponent), sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Wizard', isSpellcastingSource: true, useSpellbook: true }, { name: 'Bard', isSpellcastingSource: true }];
    sheet.spells = ['Wizard', 'Bard'].map(castingSourceName => ({ name: 'Shared spell', source: 'TEST', castingSourceName, listType: 'KNOWN' }));
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance;
    const row = (name: string) => (Array.from(fixture.nativeElement.querySelectorAll('app-editor-entry-row')) as HTMLElement[]).find(row => row.textContent?.includes(name))!;
    const wizard = sheet.spells[0], bard = sheet.spells[1];
    expect(row('Bard').querySelector('[aria-label*="to Spellbook"]')).toBeNull();
    row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Prepare Shared spell"]')!.click(); fixture.detectChanges();
    expect(editor.hasList(wizard, 'PREPARED')).toBe(true); expect(editor.hasList(bard, 'PREPARED')).toBe(false);
    expect(editor.expanded.size).toBe(0);
    row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Add Shared spell to Spellbook"]')!.click(); fixture.detectChanges();
    expect(editor.hasList(wizard, 'SPELLBOOK')).toBe(true);
    row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Remove Shared spell from Spellbook"]')!.click(); fixture.detectChanges();
    expect(editor.hasList(wizard, 'SPELLBOOK')).toBe(false); expect(editor.hasList(wizard, 'PREPARED')).toBe(true);
    const prepared = sheet.spells.find(spell => spell.listType === 'PREPARED')!;
    prepared.notes = [{ tag: 'Keep', notes: ['Prepared reminder'] }];
    row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Unprepare Shared spell"]')!.click(); fixture.detectChanges();
    expect(editor.pendingRemoval).toBe(prepared); expect(editor.hasList(wizard, 'PREPARED')).toBe(true);
    editor.pendingRemoval = undefined; fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(editor.hasList(wizard, 'PREPARED')).toBe(true);
    row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Unprepare Shared spell"]')!.click(); fixture.detectChanges(); editor.confirmRemoval(); fixture.detectChanges();
    expect(editor.hasList(wizard, 'PREPARED')).toBe(false); expect(sheet.spells).toHaveLength(2);
    const removeButton = () => row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Remove Shared spell"]')!;
    row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Add Shared spell to Spellbook"]')!.click(); fixture.detectChanges();
    expect(removeButton().disabled).toBe(true);
    expect(removeButton().title).toContain('Spellbook');
    editor.remove(wizard); expect(sheet.spells).toContain(wizard);
    expect(row('Bard').querySelector<HTMLButtonElement>('[aria-label="Remove Shared spell"]')!.disabled).toBe(false);
    row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Remove Shared spell from Spellbook"]')!.click(); fixture.detectChanges();
    expect(removeButton().disabled).toBe(false);
    row('Wizard').querySelector<HTMLButtonElement>('[aria-label="Edit Shared spell"]')!.click(); fixture.detectChanges();
    expect(editor.expanded.has(wizard)).toBe(true);
    expect(row('Wizard').querySelector('app-combat-bookmark')).not.toBeNull();
    expect(sheet.spells.every(spell => spell.listType === 'KNOWN')).toBe(true);
  });

  it('shows ritual and concentration tags in both lists and class tags in the catalog', async () => {
    await catalog();
    const sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Caster', isSpellcastingSource: true }];
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance;
    editor.openCatalog(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const choose = (scope: Element, trait: string, value: string) => {
      Array.from(scope.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${trait}"] button`))
        .find(button => button.textContent?.trim() === value)!.click();
      fixture.detectChanges();
    };
    const add = root.querySelector('app-catalog-dialog')!;
    choose(add, 'Ritual', 'Yes'); choose(add, 'Concentration', 'No');
    await editor.searchContent();
    expect(editor.total()).toBe(0);
    choose(add, 'Concentration', 'Yes');
    await editor.searchContent(); fixture.detectChanges();
    expect(editor.results().map(record => record.name)).toEqual(['Bard only']);
    const assertTags = (row: Element) => {
      for (const tag of ['Ritual', 'Concentration']) expect(row.querySelector(`[title="${tag}"]`)).not.toBeNull();
    };
    const catalogRow = add.querySelector('app-catalog-result-row')!;
    assertTags(catalogRow);
    expect(catalogRow.querySelector('[title="Bard"]')).not.toBeNull();
    await editor.addMatching(); fixture.detectChanges();
    expect(sheet.spells?.map(spell => spell.name)).toEqual(['Bard only']);
    expect(root.querySelector('app-editor-entry-row')).toBeNull();
    add.querySelector<HTMLButtonElement>('button.catalog-close')!.click(); fixture.detectChanges();
    const managedRow = root.querySelector('app-editor-entry-row')!;
    assertTags(managedRow);
    expect(managedRow.querySelector('[title="Bard"]')).toBeNull();
    choose(root, 'Ritual', 'No');
    expect(editor.selected).toEqual([]);
    choose(root, 'Ritual', 'Yes'); choose(root, 'Concentration', 'No');
    expect(editor.selected).toEqual([]);
    expect(editor.displayedFilterCount).toBe(2);
    choose(root, 'Concentration', 'Yes');
    expect(editor.selected.map(spell => spell.name)).toEqual(['Bard only']);
    editor.clearDisplayedFilters();
    expect(editor.displayedFilterCount).toBe(0);
  });

  it('combines positive and negative preparation filters and clears both together', async () => {
    const sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Wizard', isSpellcastingSource: true, useSpellbook: true }];
    sheet.spells = [
      { name: 'Book only', listType: 'SPELLBOOK', castingSourceName: 'Wizard' },
      { name: 'Both lists', listType: 'SPELLBOOK', castingSourceName: 'Wizard' },
      { name: 'Both lists', listType: 'PREPARED', castingSourceName: 'Wizard' },
      { name: 'Neither list', listType: 'KNOWN', castingSourceName: 'Wizard' },
    ];
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    fixture.componentRef.setInput('sheet', sheet);
    fixture.detectChanges(); await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('app-list-controls button[aria-expanded]')!.click();
    fixture.detectChanges();
    const choose = (group: string, value: string) => {
      Array.from(root.querySelectorAll<HTMLButtonElement>(`[role="group"][aria-label="${group}"] button`))
        .find(button => button.textContent?.trim() === value)!.click();
      fixture.detectChanges();
    };
    const selectedNames = () => fixture.componentInstance.selected.map(spell => spell.name);
    choose('In Spellbook', 'Yes');
    choose('Prepared', 'No');
    expect(selectedNames()).toEqual(['Book only']);
    expect(fixture.componentInstance.displayedFilterCount).toBe(2);
    choose('Prepared', 'Yes');
    expect(selectedNames()).toEqual(['Both lists']);
    choose('Prepared', 'All');
    expect(selectedNames()).toEqual(['Book only', 'Both lists']);
    root.querySelector<HTMLButtonElement>('[aria-label="Clear filters and search"]')!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.displayedFilterCount).toBe(0);
    expect(selectedNames()).toEqual(['Book only', 'Both lists', 'Neither list']);
  });

  it('filters catalog schools, keeps compact descriptions separate from addition, and applies schools to bulk additions', async () => {
    await catalog();
    const fixture = TestBed.createComponent(SpellsEditorComponent), sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Bard', isSpellcastingSource: true }];
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance;
    editor.openCatalog(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges(); await fixture.whenStable();
    await editor.refreshContent();
    editor.filter.schools = ['E']; await editor.searchContent(); fixture.detectChanges();
    expect(editor.results().map(record => record.name)).toEqual(['Bard only']);
    const root = fixture.nativeElement.querySelector('app-catalog-dialog');
    const row = root.querySelector('app-catalog-result-row');
    const description = row.querySelector('[aria-label="View description for Bard only"]');
    expect(description.getAttribute('aria-haspopup')).toBe('dialog');
    expect(sheet.spells ?? []).toHaveLength(0);
    row.querySelector('[aria-label="Add Bard only to Spell List"]').click(); fixture.detectChanges();
    expect(sheet.spells!.map(spell => spell.name)).toEqual(['Bard only']);
    expect(row.querySelector('button[title="Already added"]').disabled).toBe(true);
    await editor.addMatching(); expect(sheet.spells).toHaveLength(1);
    editor.filter.schools = ['V', 'E']; editor.filter.classes = ['Wizard']; editor.filter.levels = [0];
    await editor.searchContent(); expect(editor.total()).toBe(11);
    await editor.addMatching(); expect(sheet.spells).toHaveLength(12);
    expect(sheet.spells!.slice(1).every(spell => spell.entity?.school === 'V' && spell.entity.level === 0)).toBe(true);
    editor.clearCatalogFilters(); await fixture.whenStable(); await editor.searchContent(); expect(editor.total()).toBe(43);
  });

  it('retains selected filters across book changes and catalog refreshes without broadening results', async () => {
    await catalog();
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    fixture.componentRef.setInput('sheet', emptyBasicCharacter());
    await fixture.whenStable();
    const editor = fixture.componentInstance;
    await editor.refreshContent();
    const selected = { search: '', classes: ['Bard'], levels: [1], schools: ['E' as const] };
    editor.filter = structuredClone(selected);
    await editor.searchContent();
    expect(editor.total()).toBe(1);

    const books = TestBed.inject(SourceBookFilterService);
    books.setSelection(['OTHER']);
    await fixture.whenStable();
    await editor.refreshContent();
    expect(editor.filter).toEqual(selected);
    expect(editor.total()).toBe(0);
    expect(editor.classNames()).toContain('Bard');
    expect(editor.catalogLevels()).toContain(1);
    expect(editor.catalogSchools().map(school => school.value)).toContain('E');

    books.setSelection(['TEST']);
    await fixture.whenStable();
    await editor.refreshContent();
    editor.openCatalog(); editor.catalogOpen.set(false); editor.openCatalog();
    expect(editor.filter).toEqual(selected);
    expect(editor.total()).toBe(1);
    editor.clearCatalogFilters();
    await editor.searchContent();
    expect(editor.total()).toBe(42);
  });

  it('combines multiple classes and non-contiguous levels for browsing and bulk addition', async () => {
    const data = await catalog();
    const records = mapContent({ spell: [
      { name: 'Multi Cantrip', source: 'TEST', level: 0, classes: { fromClassList: [{ name: 'Wizard', source: 'TEST' }] } },
      { name: 'Multi Artificer', source: 'TEST', level: 1, classes: { fromClassList: [{ name: 'Artificer', source: 'TEST' }] } },
      { name: 'Multi Shared', source: 'TEST', level: 9, classes: { fromClassList: [{ name: 'Wizard', source: 'TEST' }, { name: 'Artificer', source: 'TEST' }] } },
      { name: 'Multi Wrong Level', source: 'TEST', level: 2, classes: { fromClassList: [{ name: 'Wizard', source: 'TEST' }] } },
      { name: 'Multi Wrong Class', source: 'TEST', level: 1, classes: { fromClassList: [{ name: 'Bard', source: 'TEST' }] } },
    ] }, 'multiselect.json').records;
    await data.cache.put(data.revision.id, records);
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    const sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Wizard', isSpellcastingSource: true }];
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; await editor.refreshContent();
    editor.filter.search = 'Multi';
    editor.toggleClass('Wizard'); editor.toggleClass('Artificer');
    editor.filter.levels = [0, 1, 9];
    await editor.searchContent();
    expect(editor.total()).toBe(3);
    await editor.addMatching();
    expect(sheet.spells!.map(spell => spell.name).sort()).toEqual(['Multi Artificer', 'Multi Cantrip', 'Multi Shared']);
    expect(sheet.spells!.filter(spell => spell.name === 'Multi Shared')).toHaveLength(1);
    editor.displayedLevels = [0, 9];
    expect(editor.selected.map(spell => spell.entity!.level)).toEqual([0, 9]);
    editor.filter.classes = []; await editor.searchContent(); expect(editor.total()).toBe(4);
    editor.filter.levels = []; await editor.searchContent(); expect(editor.total()).toBe(5);
  });

  it('finds and removes a saved spell from a book excluded by creator defaults', async () => {
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    const sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Wizard', isSpellcastingSource: true }];
    const modern: SpellEntryFull = { editorId: 'modern', name: 'Shield', source: 'XPHB', castingSourceName: 'Wizard', listType: 'KNOWN' };
    const legacy: SpellEntryFull = { ...modern, editorId: 'legacy', source: 'PHB' };
    sheet.spells = [modern, legacy];
    TestBed.inject(SourceBookFilterService).setSelection(['XPHB']);
    fixture.componentRef.setInput('sheet', sheet); fixture.detectChanges(); await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('app-list-controls button[aria-expanded]')!.click();
    fixture.detectChanges();
    const books = root.querySelector('[aria-label="Spell source books"]')!;
    const section = books.closest('details')!;
    section.open = true;
    const legacyOption = [...books.querySelectorAll('label')].find(label => label.textContent?.includes('2014'))!;
    legacyOption.querySelector('input')!.click(); fixture.detectChanges();
    expect(fixture.componentInstance.selected).toEqual([legacy]);
    expect(fixture.componentInstance.displayedFilterCount).toBe(1);
    root.querySelector<HTMLButtonElement>('[aria-label="Remove Shield"]')!.click(); fixture.detectChanges();
    expect(sheet.spells).toEqual([modern]);
    root.querySelector<HTMLButtonElement>('[aria-label="Clear filters and search"]')!.click(); fixture.detectChanges();
    expect(fixture.componentInstance.selected).toEqual([modern]);
  });

  it('bulk adds every matching page to Known, with class, maximum level and publication filters', async () => {
    await catalog();
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    const sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Wizard', isSpellcastingSource: true, useSpellbook: true }, { name: 'Bard', isSpellcastingSource: true }];
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance;
    await editor.openCatalog();
    editor.filter = { search: '', classes: ['Wizard'], levels: [0, 1, 2, 3] };
    editor.filter.publications = ['TEST'];
    const books = TestBed.inject(SourceBookFilterService);
    await editor.searchContent();
    expect(editor.classNames()).toEqual(['Bard', 'Wizard']);
    expect(editor.total()).toBe(40); expect(editor.results()).toHaveLength(30);
    editor.nextPage(1); await fixture.whenStable();
    await editor.addMatching(); await editor.addMatching();
    expect(sheet.spells).toHaveLength(40);
    expect(sheet.spells!.every(spell => spell.listType === 'KNOWN' && spell.castingSourceName === 'Wizard' && spell.entity!.level <= 3)).toBe(true);
    expect(sheet.spells![0].entity?.classes).toEqual([{ name: 'Wizard', source: 'TEST' }]);
    expect(sheet.spells![0].contentReference?.commit).toBe('b'.repeat(40));
    books.setSelection(['OTHER']); await fixture.whenStable(); await editor.searchContent();
    await editor.addMatching(); expect(sheet.spells).toHaveLength(40);
    editor.filter.publications = ['OTHER']; await editor.addMatching(); expect(sheet.spells).toHaveLength(41);
    editor.selectedSource = 'Bard'; await editor.addMatching(); expect(sheet.spells).toHaveLength(42);
    const before = structuredClone(sheet.spells);
    vi.spyOn(IndexedDbContentCache.prototype, 'searchCategory').mockRejectedValueOnce(new Error('Read failed'));
    await editor.addMatching(); expect(sheet.spells).toEqual(before); expect(editor.message()).toContain('Could not add');
  });

  it('retains Known and Spellbook when preparing; stores editable note groups and independent uses offline', async () => {
    const data = await catalog();
    const fixture = TestBed.createComponent(SpellsEditorComponent);
    const sheet = emptyBasicCharacter();
    sheet.character!.featureSources = [{ name: 'Wizard', isSpellcastingSource: true, useSpellbook: true }, { name: 'Bard', isSpellcastingSource: true }];
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance;
    await editor.refreshContent();
    editor.add(data.records[0]); editor.add(data.records[0]);
    expect(sheet.spells).toHaveLength(1);
    const known = sheet.spells![0];
    editor.addToList(known, 'SPELLBOOK'); const book = sheet.spells![1];
    editor.addToList(book, 'PREPARED'); editor.addToList(known, 'PREPARED');
    expect(sheet.spells!.map(spell => spell.listType)).toEqual(['KNOWN', 'SPELLBOOK', 'PREPARED']);
    const prepared = sheet.spells![2];
    editor.displayedPreparation.PREPARED = true; editor.toggle(prepared); fixture.detectChanges(); await fixture.whenStable();
    const annotations = fixture.debugElement.query(By.directive(EntryAnnotationsComponent)).componentInstance as EntryAnnotationsComponent;
    annotations.addNote(prepared); const group = prepared.notes![0]; group.tag = 'Tactics'; group.isEditable = false;
    annotations.addNoteEntry(group); annotations.noteDraft = 'First note'; annotations.commitNote();
    annotations.addNoteEntry(group); annotations.noteDraft = 'Second note'; annotations.commitNote();
    for (const recovery of ['SHORT_REST', 'SHORT_REST_ONE', 'LONG_REST', 'MANUAL']) {
      annotations.addUses(prepared); const use = prepared.uses!.at(-1)!;
      use.tag = 'Daily'; use.total = { kind: 'fixed', value: 3 }; use.used = 2; use.freeUsesRegainCondition = recovery;
    }
    expect(known.notes).toEqual([]); expect(book.uses).toEqual([]);
    expect(prepared.notes![0].notes).toEqual(['First note', 'Second note']);
    editor.remove(known); expect(sheet.spells).toHaveLength(3);
    editor.remove(book); expect(sheet.spells).toHaveLength(2); expect(editor.hasList(known, 'PREPARED')).toBe(true);
    editor.selectedSource = 'Bard'; editor.add(data.records[0]); const bard = sheet.spells!.at(-1)!;
    editor.addToList(bard, 'SPELLBOOK'); expect(sheet.spells).toHaveLength(3);
    fixture.detectChanges();
    validateBasicInfo(sheet);
    const repository = new IndexedDbCharacterRepository(); await repository.save(sheet, 0);
    const saved = (await repository.list()).find(entry => entry.id === sheet.character!.characterUuid)!.sheet;
    expect(saved.spells).toEqual(sheet.spells);
    editor.revision.set(null); editor.results.set([]); fixture.componentRef.setInput('sheet', saved); editor.toggle(saved.spells![1]); fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('First note');
    const rest = TestBed.inject(RestService); rest.performShortRest(saved);
    expect(saved.spells![1].uses!.map(use => use.used)).toEqual([0, 1, 2, 2]);
    rest.performLongRest(saved); expect(saved.spells![1].uses!.map(use => use.used)).toEqual([0, 0, 0, 2]);
    prepared.uses![0].total = { kind: 'fixed', value: -1 }; expect(() => validateBasicInfo(sheet)).toThrow();
  });

  it('locks preparation from every list when the prepared entry has uses, scoped to its casting source', async () => {
    const fixture = TestBed.createComponent(SpellsPageComponent);
    const sheet = emptyBasicCharacter();
    const known: SpellEntryFull = { name: 'Shield', source: 'PHB', castingSourceName: 'Wizard', listType: 'KNOWN', notes: [], uses: [] };
    const prepared: SpellEntryFull = { ...structuredClone(known), listType: 'PREPARED', uses: [{ tag: 'Daily', total: { kind: 'fixed', value: 1 }, used: 0 }] };
    const bard = { ...structuredClone(known), castingSourceName: 'Bard' };
    sheet.spells = [known, prepared, bard];
    fixture.componentRef.setInput('characterData', sheet); await fixture.whenStable();
    const page = fixture.componentInstance; const store = TestBed.inject(CharacterStore);
    const updated = vi.spyOn(store, 'setCharacter');
    expect(page.isPreparationLocked(known)).toBe(true); expect(page.isPreparationLocked(bard)).toBe(false);
    page.togglePreparedSpell(known, new Event('click')); expect(updated).not.toHaveBeenCalled();
    page.togglePreparedSpell(bard, new Event('click'));
    const result = store.characterData()!;
    expect(result.spells!.filter(spell => spell.listType === 'PREPARED')).toHaveLength(2);
    expect(sheet.spells).toHaveLength(3); // No mutation of the input list.
    const bardPrepared = result.spells!.at(-1)!; bardPrepared.notes!.push({ tag: 'Notes', notes: ['Prepared only'] });
    expect(bard.notes).toEqual([]);
    fixture.componentRef.setInput('characterData', result); fixture.detectChanges();
    const dialogs = TestBed.inject(AppDialogService);
    const cancelled = page.togglePreparedSpell(bard, new Event('click'));
    expect(dialogs.current()?.message).toContain('Shield');
    expect(store.characterData()).toBe(result);
    dialogs.finish(false);
    await cancelled;
    expect(store.characterData()).toBe(result);
    const confirmed = page.togglePreparedSpell(bard, new Event('click'));
    expect(dialogs.current()?.confirmLabel).toBe('Unprepare');
    dialogs.finish(true);
    await confirmed;
    expect(store.characterData()!.spells!.filter(spell => spell.listType === 'PREPARED')).toEqual([prepared]);
  });
});
import { AppDialogService } from '../services/app-dialog.service';
