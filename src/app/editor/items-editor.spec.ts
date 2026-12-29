import { deferred } from '../deferred.testing';
import { EDITOR_ROW_BATCH } from './editor-pages';
import { ItemCatalogState } from './item-catalog-state';
import { ItemSpellChoiceComponent } from './item-spell-choice.component';
import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ContentRecord, ImportRevision, DEFAULT_CONTENT_SOURCE, ADAPTER_VERSION, sourceIdentity } from '../content/content.model';
import { CharacterLibraryService } from '../characters/character-library.service';
import { RestService } from '../services/rest.service';
import { emptyBasicCharacter } from './basic-info';
import { createInventoryEntry } from './item-selection';
import { ItemsEditorComponent } from './items-editor.component';
import { ItemCatalogComponent } from './item-catalog.component';
import { EquipmentPageComponent } from '../sheet/equipment-page.component';
import { CharacterStore } from '../stores/character.store';
import { By } from '@angular/platform-browser';
import { SourceBookFilterService } from './source-book-filter.service';
import { IndexedDbContentCache } from '../content/content-cache';
import { vi } from 'vitest';

const revision: ImportRevision = { id: 'items-test', namespace: 'development-local', source: DEFAULT_CONTENT_SOURCE,
  sourceIdentity: sourceIdentity(DEFAULT_CONTENT_SOURCE), commit: 'a'.repeat(40), adapterVersion: ADAPTER_VERSION,
  status: 'ready', createdAt: new Date().toISOString(), files: [], diagnostics: [], metrics: { bytes: 0, records: 1, mappedBytes: 0, elapsedMs: 0 } };
const record: ContentRecord = { key: 'item-test', kind: 'item', name: 'Magic Sword', publication: 'TEST', file: 'test.json',
  data: { name: 'Magic Sword', source: 'TEST', entries: ['Sword description'], bonusWeapon: '+1' },
  links: [{ role: 'item-property', target: 'property-test' }] };

describe('Items creator', () => {
  afterEach(() => vi.restoreAllMocks());
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), ItemCatalogState] });
    TestBed.inject(SourceBookFilterService).setSelection([]);
  });
  it('renders inventory in batches while searching and editing the complete list', () => {
    const frames = new Map<number, FrameRequestCallback>();
    let id = 0;
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(callback => {
      frames.set(++id, callback);
      return id;
    });
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(frame => { frames.delete(frame); });
    const fixture = TestBed.createComponent(ItemsEditorComponent);
    const sheet = emptyBasicCharacter();
    sheet.inventory = Array.from({ length: EDITOR_ROW_BATCH + 2 }, (_, index) => ({
      name: 'Item ' + index, editorId: 'item-' + index,
    }));
    fixture.componentRef.setInput('sheet', sheet);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const rows = () => root.querySelectorAll('app-editor-entry-row');
    expect(rows()).toHaveLength(EDITOR_ROW_BATCH);
    expect(root.querySelector('.list-count')!.textContent).toContain(String(sheet.inventory.length));
    expect(root.querySelector('[role=status]')!.textContent).toContain('Loading items');
    const search = root.querySelector<HTMLInputElement>('input[name="selected-item-search"]')!;
    search.value = sheet.inventory.at(-1)!.name;
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain(search.value);
    expect(root.querySelector('[role=status]')).toBeNull();
    rows()[0].querySelector<HTMLButtonElement>('[aria-label^="Remove "]')!.click();
    fixture.detectChanges();
    expect(sheet.inventory).toHaveLength(EDITOR_ROW_BATCH + 1);
    expect(rows()).toHaveLength(0);
    search.value = '';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    for (const callback of [...frames.values()]) callback(performance.now());
    fixture.detectChanges();
    expect(rows()).toHaveLength(sheet.inventory.length);
    expect(root.querySelector('[role=status]')).toBeNull();
  });

  it('loads types only for custom edits and shares pending and completed catalog reads until filters change', async () => {
    const fixture = TestBed.createComponent(ItemsEditorComponent);
    const editor = fixture.componentInstance;
    const sheet = emptyBasicCharacter();
    const custom = { name: 'Kit', isDummy: true, editorId: 'kit' };
    sheet.inventory = [custom, { name: 'Sword', editorId: 'sword' }];
    const state = editor.library;
    const source = vi.spyOn(state.cache, 'savedSource').mockResolvedValue(DEFAULT_CONTENT_SOURCE);
    vi.spyOn(state.cache, 'active').mockResolvedValue(revision);
    const type = { ...record, kind: 'itemType', name: 'Gear', data: { abbreviation: 'G' } };
    const types = deferred<ContentRecord[]>();
    const lookup = vi.spyOn(state.cache, 'category').mockImplementation((_id, kind) =>
      kind === 'itemType' ? types.promise : Promise.resolve([]));
    const page = deferred<{ records: ContentRecord[]; total: number }>();
    const search = vi.spyOn(state.cache, 'searchCategory').mockReturnValue(page.promise);
    const refresh = vi.spyOn(state, 'refresh');
    fixture.componentRef.setInput('sheet', sheet);
    await fixture.whenStable();
    const click = (selector: string) => {
      fixture.nativeElement.querySelector(selector).click();
      fixture.detectChanges();
    };
    click('[aria-label="Edit Sword"]');
    expect(source).not.toHaveBeenCalled();
    click('[aria-label="Edit Kit"]');
    await vi.waitFor(() => expect(lookup).toHaveBeenCalledWith(revision.id, 'itemType', 0));
    expect(search).not.toHaveBeenCalled();
    const open = () => {
      click('.list-heading > button[aria-haspopup="dialog"]');
      return fixture.debugElement.query(By.directive(ItemCatalogComponent)).componentInstance as ItemCatalogComponent;
    };
    const close = () => click('app-catalog-dialog button.catalog-close');
    const first = open();
    expect(first.catalog.loading()).toBe(true);
    first.customName = 'Unfinished';
    state.search = 'Magic';
    close();
    const second = open();
    expect(second.customName).toBe('');
    expect(second.catalog.loading()).toBe(true);
    types.resolve([type]);
    page.resolve({ records: [record], total: 1 });
    await refresh.mock.results[0].value;
    fixture.detectChanges();
    expect(second.catalog.results()).toEqual([record]);
    expect(editor.library.filteredTypes()).toEqual([type]);
    expect(lookup.mock.calls.filter(call => call[1] === 'itemType')).toHaveLength(1);
    close();
    const third = open();
    expect(third.library.search).toBe('Magic');
    expect(third.catalog.results()).toEqual([record]);
    expect(refresh).toHaveBeenCalledOnce();
    expect(search).toHaveBeenCalledOnce();
    close();
    TestBed.inject(SourceBookFilterService).setSelection(['PHB']);
    await fixture.whenStable();
    expect(search).toHaveBeenCalledOnce();
    expect(state.catalog.results()).toEqual([]);
    open();
    await refresh.mock.results[1].value;
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[1][5]!(record)).toBe(false);
  });

  it('edits the optional reminder only for On Dawn and displays the item default', async () => {
    const fixture = TestBed.createComponent(ItemsEditorComponent);
    const sheet = emptyBasicCharacter();
    sheet.inventory = [{ name: 'Wand', editorId: 'wand', entity: { item: { name: 'Wand', source: 'TEST', rechargeAmount: '{@dice 1d4}' } },
      uses: [{ itemPool: 'charges', used: 1, total: { kind: 'fixed', value: 4 } }] }];
    fixture.componentRef.setInput('sheet', sheet);
    fixture.componentInstance.expanded.add(sheet.inventory[0]);
    await fixture.whenStable();
    const find = (selector: string) => fixture.nativeElement.querySelector(selector);
    find('button[title="Edit use trackers"]').click();
    await fixture.whenStable();
    const field = () => find('.tracker-fields input[type="text"]');
    expect(field()).toBeNull();
    const select = find('select.tracker-recovery');
    select.value = 'ON_DAWN';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(field().value).toBe('1d4');
    field().value = 'Half';
    field().dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(sheet.inventory[0].uses![0].dawnRecoveryText).toBe('Half');
  });

  it('opens Link Spells like Uses and edits only the chosen item tracker', async () => {
    vi.spyOn(IndexedDbContentCache.prototype, 'active').mockResolvedValue(undefined);
    const fixture = TestBed.createComponent(ItemsEditorComponent);
    const sheet = emptyBasicCharacter();
    sheet.inventory = [{ editorId: 'linked', name: 'Ring', uses: [{ tag: 'Focus', used: 0, total: { kind: 'fixed', value: 2 } }],
      entity: { item: { name: 'Ring', source: 'TEST' }, attachedSpells: [
        { name: 'Light', selectedByUser: true, spell: { level: 0 } as import('../models/character.model').SpellEntity, usageNotes: [] },
        { name: 'Fixed', usageNotes: [] },
      ] } }];
    const item = sheet.inventory[0];
    fixture.componentRef.setInput('sheet', sheet);
    fixture.componentInstance.expanded.add(item);
    await fixture.whenStable();
    const find = (selector: string) => fixture.nativeElement.querySelector(selector);
    const toggle = find('button[aria-controls^="spells-panel-"]');
    expect(find('app-item-spell-choice')).toBeNull();
    toggle.click(); await fixture.whenStable();
    const tracker = find('select[aria-label="Use tracker for Light"]');
    tracker.value = '0';
    tracker.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(item.uses![0].itemPool).toBeTruthy();
    expect(item.entity!.attachedSpells![0].casts![0].pool).toBe(item.uses![0].itemPool);
    find('button[title="Edit use trackers"]').click(); await fixture.whenStable();
    expect(find('app-item-spell-choice')).toBeNull();
    toggle.click(); await fixture.whenStable();
    expect(find('select[aria-label="Use tracker for Light"]').value).toBe('0');
    find('button[aria-label="Unlink Light"]').click(); await fixture.whenStable();
    expect(item.entity!.attachedSpells!.map(ref => ref.name)).toEqual(['Fixed']);
    expect(item.uses).toHaveLength(1);
  });

  it('resolves switch-weapon forms in the catalog description before adding the item', async () => {
    const cache = new IndexedDbContentCache();
    const imported = { ...revision, id: crypto.randomUUID(), status: 'staging' as const, source: { ...DEFAULT_CONTENT_SOURCE, owner: crypto.randomUUID() } };
    const property: ContentRecord = { key: 'switch-property', kind: 'itemProperty', name: 'Switch Weapon', publication: 'TEST', file: 'test.json',
      data: { template: 'Forms: {{item.customProperties.baseitems}}' }, links: [] };
    const finesse: ContentRecord = { key: 'finesse-property', kind: 'itemProperty', name: 'Finesse', publication: 'XPHB', file: 'items-base.json',
      data: { template: '{{prop_name_lower}}' }, links: [] };
    const weapon: ContentRecord = { ...record, key: 'hinge-spear', name: 'Hinge Spear',
      data: { name: 'Hinge Spear', source: 'TEST', customProperties: { baseitems: '{@item Pike|XPHB}, {@item Spear|XPHB}' }, entries: [] },
      links: [{ role: 'item-property', target: property.key }, { role: 'item-property', target: finesse.key }] };
    await cache.stage(imported); await cache.put(imported.id, [property, finesse, weapon]);
    const savedSource = vi.spyOn(IndexedDbContentCache.prototype, 'savedSource').mockResolvedValue(imported.source);
    const active = vi.spyOn(IndexedDbContentCache.prototype, 'active').mockResolvedValue({ ...imported, status: 'ready' });
    const fixture = TestBed.createComponent(ItemCatalogComponent);
    try {
      fixture.componentRef.setInput('sheet', emptyBasicCharacter());
      await fixture.whenStable();
      await fixture.componentInstance.refreshContent();
      expect(fixture.componentInstance.catalogEntries(weapon)).toEqual([
        { type: 'entries', name: 'Switch Weapon', entries: ['Forms: {@item Pike|XPHB}, {@item Spear|XPHB}'] },
        { type: 'entries', name: 'Finesse', entries: ['finesse'] },
      ]);
      expect(property.data['template']).toBe('Forms: {{item.customProperties.baseitems}}');
    } finally {
      fixture.destroy(); savedSource.mockRestore(); active.mockRestore();
      await cache.discard(imported.id);
    }
  });
  it('shows saved property details in descriptions while keeping custom-description editing separate', async () => {
    const fixture = TestBed.createComponent(ItemsEditorComponent);
    fixture.componentRef.setInput('sheet', emptyBasicCharacter());
    await fixture.whenStable();
    const editor = fixture.componentInstance;
    const item = { name: 'Hinge Spear', entity: { item: { name: 'Hinge Spear', source: 'TEST', entries: [] }, properties: [
      { name: 'Switch Weapon', entry: { type: 'entries' as const, entries: ['Forms: Pike, Spear'] } },
    ] } };
    expect(editor.descriptionEntries(item)).toEqual([{ type: 'entries', name: 'Switch Weapon', entries: [item.entity.properties[0].entry] }]);
    expect(editor.entries(item)).toEqual([]);
  });
  it('filters type choices by source, clears excluded draft choices, and preserves saved types', async () => {
    // This test supplies its own types. Ignore libraries installed by other IndexedDB tests.
    const cache = TestBed.inject(ItemCatalogState).cache;
    vi.spyOn(cache, 'savedSource').mockResolvedValue(DEFAULT_CONTENT_SOURCE);
    vi.spyOn(cache, 'active').mockResolvedValue(undefined);
    const books = TestBed.inject(SourceBookFilterService);
    books.setSelection([]);
    const sheet = emptyBasicCharacter();
    const catalogFixture = TestBed.createComponent(ItemCatalogComponent);
    const editorFixture = TestBed.createComponent(ItemsEditorComponent);
    catalogFixture.componentRef.setInput('sheet', sheet);
    editorFixture.componentRef.setInput('sheet', sheet);
    await catalogFixture.whenStable(); await editorFixture.whenStable();
    const catalog = catalogFixture.componentInstance, editor = editorFixture.componentInstance;
    // IndexedDB work is not tracked by fixture stability; finish metadata loading before replacing test choices.
    await catalog.refreshContent();
    const types: ContentRecord[] = ['PHB', 'XPHB'].map(publication => ({
      key: publication, kind: 'itemType', name: 'Gear', publication, file: 'test.json',
      data: { abbreviation: 'G' }, links: [],
    }));
    catalog.library.types.set(types); editor.library.types.set(types);
    catalog.customName = 'Kit'; catalog.customType = 'PHB'; catalog.addCustom();
    const item = sheet.inventory![0];
    editor.change();
    catalog.customType = 'PHB';
    books.setSelection(['XPHB']);
    await catalogFixture.whenStable();
    expect(catalog.library.filteredTypes().map(type => type.publication)).toEqual(['XPHB']);
    expect(editor.library.filteredTypes().map(type => type.publication)).toEqual(['XPHB']);
    expect(catalog.customType).toBe('');
    expect(item.entity!.item.type).toBe('G|PHB');
    expect(editor.hasType(item)).toBe(false);
    editor.setType(item, 'G|XPHB');
    expect(item.entity!.item.type).toBe('G|XPHB');
    editor.setType(item, 'G|PHB');
    expect(item.entity!.item.type).toBe('G|XPHB');
    books.setSelection([]);
    expect(editor.library.filteredTypes()).toHaveLength(2);
    expect(catalog.library.filteredTypes()).toHaveLength(2);
  });
  it('embeds resolved properties in viewer format without retaining mutable catalog objects', async () => {
    const property: ContentRecord = { key: 'property-test', kind: 'itemProperty', name: 'Special', publication: 'TEST', file: 'test.json',
      data: { entries: ['First paragraph', 'Second paragraph'] }, links: [] };
    const item = await createInventoryEntry({ get: async () => property }, record, revision);
    expect(item.entity!.properties![0].entry).toEqual({ type: 'entries', entries: ['First paragraph', 'Second paragraph'] });
    expect(item.contentReference!.key).toBe(record.key);
    expect(item.count).toBe(1);
    item.entity!.item.name = 'Changed';
    expect(record.data['name']).toBe('Magic Sword');
  });
  it('adds custom items, persists annotations, and requires confirmation before removing them', async () => {
    // Custom-item editing must not depend on content left installed by another test.
    vi.spyOn(IndexedDbContentCache.prototype, 'savedSource').mockResolvedValue(DEFAULT_CONTENT_SOURCE);
    vi.spyOn(IndexedDbContentCache.prototype, 'active').mockResolvedValue(undefined);
    const fixture = TestBed.createComponent(ItemsEditorComponent);
    const sheet = emptyBasicCharacter();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance;
    const catalogFixture = TestBed.createComponent(ItemCatalogComponent);
    catalogFixture.componentRef.setInput('sheet', sheet); await catalogFixture.whenStable();
    const catalog = catalogFixture.componentInstance;
    await catalog.refreshContent();
    catalog.library.types.set([{ key: 'gear-type', kind: 'itemType', name: 'Adventuring Gear', publication: 'TEST',
      file: 'test.json', data: { abbreviation: 'G', source: 'TEST' }, links: [] }]);
    catalog.customType = 'gear-type'; catalog.customValue = 250;
    catalog.customName = 'Travel Supplies'; catalog.customDescription = 'A useful kit.\n\nIncludes rope.'; catalog.addCustom();
    const item = sheet.inventory![0];
    expect(item.entity).toMatchObject({ itemType: 'Adventuring Gear', item: { type: 'G|TEST', value: 250 } });
    expect(catalog.customType).toBe(''); expect(catalog.customValue).toBeNull();
    editor.library.types.set(catalog.library.types());
    editor.expanded.add(item); editor.change(); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input[type="number"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('select')).not.toBeNull();
    editor.setValue(item, -1);
    expect(item.entity!.item.value).toBe(250);
    expect(editor.invalidValues.has(item)).toBe(true);
    editor.setValue(item, 0);
    expect(item.entity!.item.value).toBe(0);
    expect(editor.invalidValues.has(item)).toBe(false);
    editor.setValue(item, null);
    expect(item.entity!.item.value).toBeUndefined();
    editor.setValue(item, 500);
    editor.setType(item, '');
    expect(item.entity!.itemType).toBeUndefined();
    editor.setType(item, 'G|TEST');
    expect(item.entity).toMatchObject({ itemType: 'Adventuring Gear', item: { type: 'G|TEST', value: 500 } });
    editor.library.types.set([]); editor.change(); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('select').textContent).toContain('Adventuring Gear (saved type)');
    expect(editor.description(item)).toBe('A useful kit.\n\nIncludes rope.');
    expect(item.entity!.item.entries).toEqual([{ text: 'A useful kit.' }, { text: 'Includes rope.' }]);
    editor.setDescription(item, 'Updated description');
    expect(editor.description(item)).toBe('Updated description');
    expect(item.allowMultiples).toBe(false);
    editor.setStackable(item, true);
    editor.setCount(item, 3);
    editor.setStackable(item, false);
    editor.setStackable(item, true);
    expect(item.count).toBe(3);
    editor.setCount(item, 0);
    expect(item.count).toBe(0);
    editor.setCount(item, 3);
    item.isEquipped = true;
    item.notes = [{ tag: 'Contents', notes: ['Rope', 'Chalk'], isEditable: true }];
    item.uses = [{ tag: 'Charges', total: { kind: 'fixed', value: 4 }, used: 2, freeUsesRegainCondition: 'SHORT_REST_ONE' }];
    const library = TestBed.inject(CharacterLibraryService);
    await library.save(sheet, 0);
    expect((await library.get(sheet.character!.characterUuid!))!.sheet.inventory).toEqual(sheet.inventory);
    TestBed.inject(RestService).performShortRest(sheet);
    expect(item.uses[0].used).toBe(1);
    editor.remove(item);
    expect(editor.pendingRemoval).toBe(item);
    expect(sheet.inventory).toHaveLength(1);
    editor.confirmRemoval(); expect(sheet.inventory).toHaveLength(0);
  });
  it('rejects invalid custom values and types, and preserves zero or unspecified values', async () => {
    const fixture = TestBed.createComponent(ItemCatalogComponent);
    const sheet = emptyBasicCharacter();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const catalog = fixture.componentInstance;
    catalog.customName = 'Keepsake';
    for (const value of [-1, 1.5, NaN, Infinity]) {
      catalog.customValue = value; catalog.addCustom();
      expect(sheet.inventory ?? []).toHaveLength(0);
    }
    catalog.customValue = 0; catalog.customType = 'missing'; catalog.addCustom();
    expect(sheet.inventory ?? []).toHaveLength(0);
    catalog.customType = ''; catalog.addCustom();
    expect(sheet.inventory![0].entity!.item.value).toBe(0);
    catalog.customName = 'Unknown value'; catalog.addCustom();
    expect(sheet.inventory![1].entity!.item.value).toBeUndefined();
    expect(sheet.inventory![1].entity!.itemType).toBeUndefined();
  });
  it('prompts once per new spell item, including cantrips, and lets the user defer the choice', async () => {
    vi.spyOn(IndexedDbContentCache.prototype, 'savedSource').mockResolvedValue(DEFAULT_CONTENT_SOURCE);
    vi.spyOn(IndexedDbContentCache.prototype, 'active').mockResolvedValue(revision);
    const fixture = TestBed.createComponent(ItemCatalogComponent);
    const sheet = emptyBasicCharacter();
    fixture.componentRef.setInput('sheet', sheet);
    await fixture.whenStable();
    const catalog = fixture.componentInstance;
    await catalog.refreshContent();
    const scroll = { ...record, links: [], data: { ...record.data, spellScrollLevel: 0 } };
    await catalog.add(scroll);
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('input[aria-label="Search spells"]')).not.toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Add spell');
    fixture.nativeElement.querySelector('button[aria-label="Skip"]').click();
    await fixture.whenStable();
    expect(sheet.inventory).toHaveLength(1);
    expect(fixture.nativeElement.querySelector('app-item-spell-choice')).toBeNull();
    await catalog.add(scroll);
    await fixture.whenStable();
    const picker = fixture.debugElement.query(By.directive(ItemSpellChoiceComponent)).componentInstance as ItemSpellChoiceComponent;
    const spell: ContentRecord = { ...record, kind: 'spell', name: 'Light', publication: 'XPHB', links: [],
      data: { name: 'Light', source: 'XPHB', level: 0, school: 'V', time: [{ number: 1, unit: 'action' }],
        components: { v: true }, range: { type: 'point', distance: { type: 'touch' } },
        duration: [{ type: 'instant' }], entries: ['Light'] } };
    expect(picker.query().includes(spell)).toBe(true);
    expect(picker.query().includes({ ...spell, data: { ...spell.data, level: 1 } })).toBe(false);
    picker.save(spell);
    await fixture.whenStable();
    expect(sheet.inventory).toHaveLength(2);
    expect(sheet.inventory![1].entity?.attachedSpells?.[0].name).toBe('Light');
    expect(fixture.nativeElement.querySelector('app-item-spell-choice')).toBeNull();
  });

  it('uses the shared filtered catalog in the viewer without offering annotation configuration', async () => {
    const sheet = emptyBasicCharacter();
    const store = TestBed.inject(CharacterStore); store.setCharacter(sheet);
    const fixture = TestBed.createComponent(EquipmentPageComponent);
    fixture.componentRef.setInput('characterData', sheet); await fixture.whenStable();
    fixture.componentInstance.isAddingItem.set(true); await fixture.whenStable();
    const catalog = fixture.debugElement.query(By.directive(ItemCatalogComponent)).componentInstance as ItemCatalogComponent;
    expect(fixture.nativeElement.querySelector('app-source-book-filter')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('app-entry-annotations-editor')).toBeNull();
    catalog.stackable = true; catalog.quantity = 5; catalog.asContainer = true;
    catalog.customName = 'Arrows'; catalog.customDescription = 'A bundle of arrows'; catalog.addCustom();
    expect(store.characterData()!.inventory![0]).toMatchObject({ name: 'Arrows', allowMultiples: true, count: 5, uses: [], notes: [] });
    expect(store.characterData()!.inventoryLayout!.containerIds).toContain(store.characterData()!.inventory![0].editorId);
    expect(store.characterData()).not.toBe(sheet);
    // Parent input follows the updated store in the sheet.
    fixture.componentRef.setInput('characterData', store.characterData()); await fixture.whenStable();
    catalog.catalog.revision.set(revision);
    await catalog.add({ ...record, links: [] });
    expect(store.characterData()!.inventory![1].entity!.item.bonusWeapon).toBe('+1');
    expect(store.characterData()!.inventory![1].isDummy).not.toBe(true);
    expect(store.characterData()!.inventoryLayout!.containerIds).toContain(store.characterData()!.inventory![1].editorId);
  });
});
