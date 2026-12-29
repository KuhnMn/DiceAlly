import { createWizardBaseline } from './wizard-bookkeeping';
import { mergeWizardPrefill, WizardState } from './wizard-prefill';
import { WizardOriginComponent } from './wizard-origin.component';
import { wizardComparison } from './creator-overview';
import { canonicalClassRecord, isClassKind } from '../content/class-adapter';
import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FeaturesEditorComponent } from './features-editor.component';
import { EntryAnnotationsEditor } from './entry-annotations-editor';
import { By } from '@angular/platform-browser';
import { FeatureSourcePickerComponent } from './feature-source-picker.component';

function annotationEditor(editor: FeaturesEditorComponent) {
  return new class extends EntryAnnotationsEditor {
    change() { editor.change(); }
  }();
}
import { IndexedDbCharacterRepository } from '../characters/indexeddb-character-repository';
import { emptyBasicCharacter } from './basic-info';
import { IndexedDbContentCache } from '../content/content-cache';
import { mapContent } from '../content/content-adapter';
import { DEFAULT_CONTENT_SOURCE, ImportRevision, sourceIdentity } from '../content/content.model';
import { RestService } from '../services/rest.service';
import { EntryRendererComponent } from '../entries/entry-renderer.component';
import { createFeatureEntry, featureFilterValues, matchesFeatureFilters } from './feature-selection';
import { FeaturesPageComponent } from '../sheet/features-page.component';

function featureSheet() {
  const sheet = emptyBasicCharacter();
  sheet.character!.featureSources = ['General', 'First'].map(name => ({ name, isGeneralFeatureSource: true }));
  return sheet;
}

async function catalog() {
  const source = { ...DEFAULT_CONTENT_SOURCE, owner: 'feature-editor-test' };
  const revision: ImportRevision = { id: crypto.randomUUID(), namespace: 'development-local', source,
    sourceIdentity: sourceIdentity(source), commit: 'a'.repeat(40), adapterVersion: 6, status: 'staging',
    createdAt: new Date().toISOString(), files: [], diagnostics: [], metrics: { bytes: 0, records: 48, elapsedMs: 0, mappedBytes: 0 } };
  const records = mapContent({
    classFeature: ['Fighter', 'Rogue'].map(className => ({ name: 'Training', source: 'PHB', className, classSource: 'PHB', level: 1, entries: ['Selected description'] })),
    subclassFeature: [{ name: 'Improved Training', source: 'PHB', className: 'Fighter', classSource: 'PHB', subclassShortName: 'Champion', subclassSource: 'PHB', level: 3, entries: ['Subclass text'] }],
    feat: Array.from({ length: 45 }, (_, i) => ({ name: `Feat ${String(i).padStart(2, '0')}`, source: 'TEST', entries: ['Feat text'] })),
    optionalfeature: [{ name: 'Style', source: 'TEST', featureType: ['FS'], entries: ['Style text'] }],
  }, 'synthetic.json').records.map(record => isClassKind(record.kind) ? canonicalClassRecord(record) : record);
  const cache = new IndexedDbContentCache(); await cache.stage(revision); await cache.put(revision.id, records); await cache.activate(revision);
  await cache.saveSource('development-local', source);
  return { cache, revision, records };
}

describe('Feature editor', () => {
  beforeEach(() => TestBed.configureTestingModule({ imports: [FeaturesEditorComponent], providers: [provideRouter([])] }));

  it('keeps the pencil for personal features and shows sparkles only during a wizard link', () => {
    const state: WizardState = { revisionId: 'test', classes: [], answers: {}, options: {}, baseline: [], protectedPaths: [] };
    const grant = { path: ['features', 'gift'], scope: 'features', label: 'Gift',
      value: { editorId: 'gift', name: 'Gift', source: 'TEST', featureSourceName: 'First' } };
    const fixture = TestBed.createComponent(WizardOriginComponent);
    const icon = (sheet: ReturnType<typeof featureSheet>) => {
      fixture.componentRef.setInput('sheet', sheet);
      fixture.componentRef.setInput('path', ['features', sheet.features![0].editorId]);
      fixture.componentRef.setInput('label', 'Gift');
      fixture.detectChanges();
      return fixture.componentInstance.status().icon;
    };
    const apply = (sheet: ReturnType<typeof featureSheet>, grants = [grant]) =>
      mergeWizardPrefill(sheet, sheet.creatorWizard ?? state, grants).sheet;
    const manual = featureSheet();
    manual.features = [{ ...grant.value, editorId: 'mine' }];
    expect(icon(manual)).toBe('edit');
    const linked = apply(manual);
    expect(linked.features).toEqual(manual.features);
    expect(icon(linked)).toBe('edit-sparkles');
    expect(wizardComparison(linked).map(row => row.path)).toEqual([['features', 'mine']]);
    expect(icon(apply(linked, []))).toBe('edit');
    manual.creatorWizard = { ...state, featChoices: [{ id: 'choice', label: 'Origin', featureId: 'mine' }] };
    expect(icon(manual)).toBe('edit-sparkles');

    const generated = apply(featureSheet());
    expect(icon(generated)).toBe('wand');
    generated.features![0].name = 'My gift';
    expect(icon(generated)).toBe('edit-sparkles');
    const kept = apply(generated);
    expect(icon(kept)).toBe('edit-sparkles');
    const detached = apply(kept, []);
    expect(detached.features![0].name).toBe('My gift');
    expect(icon(detached)).toBe('edit');
    generated.creatorWizard!.baseline[0].locked = true;
    expect(icon(apply(generated))).toBe('lock');
    expect(icon(apply(generated, []))).toBe('lock');
    expect(apply(apply(featureSheet()), []).features).toEqual([]);
  });

  it('updates the feature badge on annotation edits and allows an explicit reset', async () => {
    const sheet = featureSheet();
    sheet.features = [{editorId:'gift',name:'Gift',featureSourceName:'First',notes:[],uses:[]}];
    const value = sheet.features[0];
    sheet.creatorWizard = {revisionId:'test',classes:[],answers:{},options:{},protectedPaths:[],
      baseline:[createWizardBaseline({value,path:['features','gift'],scope:'features',label:'Gift'})]};
    const fixture = TestBed.createComponent(FeaturesEditorComponent);
    fixture.componentRef.setInput('sheet',sheet);
    await fixture.whenStable();
    const button = () => fixture.nativeElement.querySelector('app-wizard-origin button') as HTMLButtonElement;
    expect(button().ariaLabel).toContain('Class Wizard');
    annotationEditor(fixture.componentInstance).addUses(value);
    await fixture.whenStable();
    expect(button().ariaLabel).toContain('Modified');
    value.notes = [{tag:'Strategy',notes:['My note']}];
    fixture.componentInstance.change();
    button().click();
    await fixture.whenStable();
    const hint = document.querySelector('.wizard-hint')!;
    expect(hint.textContent).toContain('Notes, Uses');
    const reset = Array.from(hint.querySelectorAll('button')).find(button => button.textContent.includes('Reset entire entry'));
    reset!.click();
    await fixture.whenStable();
    expect(button().ariaLabel).toContain('Ready for Wizard');
    expect(value.notes).toHaveLength(1);
  });

  it('locks and unlocks a single generated tracker from its own hint', async () => {
    const sheet = featureSheet();
    const value = {editorId:'gift', name:'Gift', featureSourceName:'First',
      uses:[{tag:'Uses',total:{kind:'fixed' as const,value:3},used:1}]};
    sheet.features = [value];
    sheet.creatorWizard = {revisionId:'test',classes:[],answers:{},options:{},protectedPaths:[],
      baseline:[createWizardBaseline({value,path:['features','gift'],scope:'features',label:'Gift'})]};
    const fixture = TestBed.createComponent(FeaturesEditorComponent);
    fixture.componentRef.setInput('sheet',sheet);
    await fixture.whenStable();
    fixture.nativeElement.querySelector('button[title="Edit details"]').click();
    await fixture.whenStable();
    fixture.nativeElement.querySelector('button[title="Edit use trackers"]').click();
    await fixture.whenStable();
    const button = () => fixture.nativeElement.querySelector('.use-tracker app-wizard-origin button') as HTMLButtonElement;
    const toggle = async () => {
      button().click();
      await fixture.whenStable();
      document.querySelector<HTMLButtonElement>('.wizard-hint button')!.click();
      await fixture.whenStable();
    };
    expect(button().ariaLabel).toContain('Class Wizard');
    await toggle();
    expect(button().ariaLabel).toContain('Locked');
    expect(sheet.creatorWizard.baseline[0].locked).toBeUndefined();
    await toggle();
    expect(button().ariaLabel).toContain('Class Wizard');
  });

  it('matches the visible sheet order across sources, categories and searches without changing the saved order', () => {
    const sheet = { ...featureSheet(), features: [
      { name: 'Training', featureSourceName: 'First', featureEntity: { level: 10 } },
      { name: 'Tools', featureSourceName: 'General', featureEntity: { level: 3 } },
      { name: 'Advanced Training', featureSourceName: 'First', featureEntity: { level: 3 } },
      { name: 'Custom', featureSourceName: 'First' },
      { name: 'A feat', featEntity: { category: 'O' } },
      { name: 'Z feat', featEntity: { category: 'G' } },
      { name: 'A choice', optionalFeatureEntity: { featureType: ['MM'] } },
      { name: 'Z choice', optionalFeatureEntity: { featureType: ['EI'] } },
    ] };
    const original = [...sheet.features];
    const creator = TestBed.createComponent(FeaturesEditorComponent);
    const viewer = TestBed.createComponent(FeaturesPageComponent);
    creator.componentRef.setInput('sheet', sheet);
    viewer.componentRef.setInput('characterData', sheet);
    const editor = creator.componentInstance, page = viewer.componentInstance;
    function check(type: 'CLASS_FEATURE' | 'FEAT' | 'OPTIONAL_FEATURE', names: string[], search = '') {
      editor.selectedType = type;
      editor.listSearch = search;
      page.setFeatureView(type);
      page.searchQuery.set(search);
      expect(editor.selected.map(row => row.name)).toEqual(names);
      expect(editor.selected).toEqual(page.featureGroups().flatMap(group => group.features));
    }
    check('CLASS_FEATURE', ['Custom', 'Advanced Training', 'Tools', 'Training']);
    check('CLASS_FEATURE', ['Training', 'Advanced Training'], 'Training');
    check('FEAT', ['Z feat', 'A feat']);
    check('OPTIONAL_FEATURE', ['Z choice', 'A choice']);
    expect(sheet.features).toEqual(original);
  });

  it('shows bonus and resource indicators beside the feature name and removes them when cleared', async () => {
    const fixture = TestBed.createComponent(FeaturesEditorComponent), sheet = featureSheet();
    sheet.features = [{ editorId: 'strong', name: 'Strong feat', featureType: 'FEAT', source: 'TEST', featureSourceName: 'General',
      resourceLinks: [{ resourceId: 'pool', amount: 1 }],
      featEntity: { name: 'Strong feat', source: 'TEST', entries: [], ability: [{ str: 2 }] } }];
    fixture.componentRef.setInput('sheet', sheet);
    fixture.componentInstance.setType('FEAT'); await fixture.whenStable();
    const row = fixture.nativeElement.querySelector('app-editor-entry-row') as HTMLElement;
    const indicator = row.querySelector<HTMLElement>('[role="img"][aria-label^="Stat bonuses:"]')!;
    expect(indicator.title).toContain('+2 STR');
    const name = row.querySelector('p[title="Strong feat"]')!;
    expect(name.parentElement!.querySelector('[role="img"][aria-label^="Stat bonuses:"]')).toBe(indicator);
    expect(row.textContent).not.toContain('+2 STR');
    expect(name.parentElement!.querySelector('[aria-label="Linked resources: 1"]')).not.toBeNull();
    indicator.click(); await fixture.whenStable();
    const bonusButton = [...row.querySelectorAll<HTMLButtonElement>('[aria-label="Entry tools"] button')]
      .find(button => button.textContent!.includes('Stat Bonuses'))!;
    bonusButton.click(); await fixture.whenStable();
    const type = row.querySelector<HTMLSelectElement>('[aria-label="Stat bonuses editor"] select')!;
    type.value = 'none'; type.dispatchEvent(new Event('change')); await fixture.whenStable();
    expect(row.querySelector('[role="img"][aria-label^="Stat bonuses:"]')).toBeNull();
    sheet.features![0].resourceLinks = [];
    fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(row.querySelector('[aria-label^="Linked resources:"]')).toBeNull();
    fixture.destroy();
  });

  it('shows requirements before adding feats and optional features without enforcing eligibility', async () => {
    const data = await catalog();
    const fixture = TestBed.createComponent(FeaturesEditorComponent), sheet = featureSheet();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; await editor.refreshContent();
    const examples = mapContent({
      feat: [{ name: 'Actor', source: 'XPHB', prerequisite: [{ level: 4, ability: [{ cha: 13 }] }], entries: ['Actor description'] }],
      optionalfeature: [{ name: 'Devouring Blade', source: 'XPHB', featureType: ['EI'], prerequisite: [{ level: { level: 12, class: { name: 'Warlock' } }, optionalfeature: ['thirsting blade|xphb'] }], entries: ['Invocation description'] }],
    }, 'prerequisite-test.json').records;
    editor.catalogOpen = true; editor.revision.set(data.revision); editor.selectedSource = 'General';
    for (const record of examples) {
      editor.selectedType = record.kind === 'feat' ? 'FEAT' : 'OPTIONAL_FEATURE';
      editor.results.set([record]); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
      const row = fixture.nativeElement.querySelector('app-catalog-result-row') as HTMLElement;
      expect(row.textContent).not.toContain('Prerequisites');
      const button = row.querySelector('button[aria-label^="Add "]') as HTMLButtonElement;
      expect(button.disabled).toBe(false);
      row.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]')!.click(); fixture.detectChanges();
      const description = row.querySelector('dialog')!;
      expect(description.textContent).toContain('Prerequisites');
      expect(description.textContent).toContain(record.kind === 'feat' ? 'Charisma 13+' : 'Thirsting Blade');
      expect(description.textContent).toContain(record.kind === 'feat' ? 'Level 4+' : 'Warlock Level 12+');
      expect(description.textContent).not.toContain('|xphb');
      button.click(); fixture.detectChanges();
      expect(sheet.features?.some(feature => feature.name === record.name)).toBe(true);
    }
  });

  it('requires a real feature source for catalog and custom additions', async () => {
    const data = await catalog(), fixture = TestBed.createComponent(FeaturesEditorComponent), sheet = emptyBasicCharacter();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; await editor.refreshContent();
    const record = data.records.find(record => record.kind === 'classFeature')!;
    editor.customName = 'Custom'; editor.add(record); editor.addCustom();
    expect(sheet.features ?? []).toHaveLength(0);
    sheet.character!.featureSources = [{ name: 'General', isGeneralFeatureSource: true }];
    for (const source of ['', 'Missing']) {
      editor.selectedSource = source; editor.add(record); editor.addCustom();
      expect(sheet.features ?? []).toHaveLength(0);
    }
    editor.selectedSource = 'General'; editor.add(record); editor.addCustom();
    expect(sheet.features).toHaveLength(2);
    expect(sheet.features!.every(feature => feature.featureSourceName === 'General')).toBe(true);
    editor.openCatalog(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    const picker = fixture.debugElement.queryAll(By.directive(FeatureSourcePickerComponent))
      .map(element => element.componentInstance as FeatureSourcePickerComponent).find(component => component.mode() === 'dropdown')!;
    expect(picker.options.some(option => option.value === '')).toBe(false);
  });

  it('keeps source assignment in the Add dialog only and preserves existing assignments', async () => {
    const data = await catalog(), fixture = TestBed.createComponent(FeaturesEditorComponent), sheet = featureSheet();
    sheet.character!.featureSources = ['First', 'Second', 'Third'].map(name => ({ name, isGeneralFeatureSource: true }));
    const record = data.records.find(record => record.kind === 'subclassFeature')!;
    const first = createFeatureEntry(record, data.revision, { sourceName: 'First' });
    const second = createFeatureEntry(record, data.revision, { sourceName: 'Second' });
    delete second.contentReference;
    const unassigned = createFeatureEntry(record, data.revision);
    sheet.features = [first, second, unassigned];
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance;
    editor.toggle(first); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    const dropdowns = () => fixture.debugElement.queryAll(By.directive(FeatureSourcePickerComponent))
      .map(element => element.componentInstance as FeatureSourcePickerComponent).filter(component => component.mode() === 'dropdown');
    expect(dropdowns()).toHaveLength(0);
    editor.openCatalog(); fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(dropdowns()).toHaveLength(1);
    const picker = dropdowns()[0]; expect(picker.heading()).toBe('Add to Source');
    picker.selected.emit('Third'); expect(editor.targetSource).toBe('Third');
    expect(sheet.features!.map(feature => feature.featureSourceName)).toEqual(['First', 'Second', undefined]);
  });

  it('allows repeat feats and optional features with independent state and shared source assignments', async () => {
    const data = await catalog(), fixture = TestBed.createComponent(FeaturesEditorComponent), sheet = featureSheet();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; await editor.refreshContent();
    for (const [kind, type] of [['feat', 'FEAT'], ['optionalfeature', 'OPTIONAL_FEATURE']] as const) {
      editor.selectedType = type; editor.selectedSource = 'First';
      const record = data.records.find(record => record.kind === kind)!;
      editor.add(record); editor.add(record);
      const [first, second] = sheet.features!.slice(-2);
      expect(editor.isSelected(record)).toBe(false);
      expect(editor.hasExisting(record)).toBe(true);
      expect(first.editorId).not.toBe(second.editorId);
      annotationEditor(editor).addNote(first); annotationEditor(editor).addUses(first);
      expect(second.notes).toEqual([]); expect(second.uses).toEqual([]);
      expect(first.featureSourceName).toBe('First'); expect(second.featureSourceName).toBe('First');
    }
    expect(sheet.features).toHaveLength(4);
  });

  it('combines class and exact level filters in the catalog, editor and playing sheet', async () => {
    const data = await catalog(), fixture = TestBed.createComponent(FeaturesEditorComponent), sheet = featureSheet();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; editor.sourceBooks.setSelection([]); await fixture.whenStable(); await editor.refreshContent();
    expect(editor.catalogOptions()).toEqual({ classes: ['Fighter', 'Rogue'], levels: [1, 3], categories: [] });
    editor.catalogClasses = ['Fighter']; editor.catalogLevels = [3]; await editor.searchContent();
    expect(editor.results().map(record => record.name)).toEqual(['Improved Training']);
    editor.catalogClasses = ['Fighter', 'Rogue']; editor.catalogLevels = [1]; await editor.searchContent();
    expect(editor.results()).toHaveLength(2);
    sheet.features = data.records.filter(record => ['classFeature', 'subclassFeature'].includes(record.kind)).map(record => createFeatureEntry(record, data.revision));
    editor.displayedClasses = ['Fighter']; editor.displayedLevels = [3]; expect(editor.selected.map(feature => feature.name)).toEqual(['Improved Training']);
    fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    const viewer = TestBed.createComponent(FeaturesPageComponent); viewer.componentRef.setInput('characterData', sheet); viewer.detectChanges();
    viewer.componentInstance.featureLevels.set([3]); viewer.detectChanges();
    expect(viewer.componentInstance.sortedFeatures().map(feature => feature.name)).toEqual(['Improved Training']);
    expect(viewer.componentInstance.activeFilterCount()).toBe(1);
    viewer.componentInstance.clearFilters(); expect(viewer.componentInstance.sortedFeatures()).toHaveLength(3);
    editor.clearCatalogFilters(); await fixture.whenStable(); await editor.searchContent(); expect(editor.results()).toHaveLength(3);
  });

  it('filters explicit prerequisites without inferring eligibility for custom or unclassified features', () => {
    const data = { prerequisite: [{ level: { level: 5, class: { name: 'Warlock' } } }, { level: 4 }] };
    expect(featureFilterValues(data)).toEqual({ classes: ['Warlock'], levels: [5, 4] });
    expect(matchesFeatureFilters(data, ['warlock'], [5])).toBe(true);
    expect(matchesFeatureFilters(data, ['Wizard'], [5])).toBe(false);
    expect(matchesFeatureFilters({}, [], [])).toBe(true);
    expect(matchesFeatureFilters({}, [], [1])).toBe(false);
  });

  it('keeps annotated features until removal is confirmed in the themed dialog', async () => {
    const fixture = TestBed.createComponent(FeaturesEditorComponent);
    const sheet = featureSheet();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; const notes = annotationEditor(editor);
    editor.customName = 'Tracked feature'; editor.addCustom();
    const feature = sheet.features![0]; notes.addNote(feature);
    editor.remove(feature); await fixture.whenStable();
    expect(sheet.features).toContain(feature);
    const dialog = fixture.nativeElement.querySelector('[role="alertdialog"]');
    expect(dialog.textContent).toContain('Tracked feature');
    dialog.querySelector('footer button').click(); await fixture.whenStable();
    expect(editor.pendingRemoval).toBeUndefined();
    expect(sheet.features).toContain(feature);
    editor.remove(feature); await fixture.whenStable();
    fixture.nativeElement.querySelector('.remove-button').click(); await fixture.whenStable();
    expect(sheet.features).not.toContain(feature);
    expect(fixture.nativeElement.querySelector('[role="alertdialog"]')).toBeNull();
  });

  it('renders plain descriptions without JSON quotes and keeps separate entries under a heading', async () => {
    const renderer = TestBed.createComponent(EntryRendererComponent);
    renderer.componentRef.setInput('entries', ['Plain description']); await renderer.whenStable();
    expect(renderer.nativeElement.textContent.trim()).toBe('Plain description');
    const fixture = TestBed.createComponent(FeaturesEditorComponent); const sheet = featureSheet();
    sheet.character!.abilityScores!.intelligence = 16;
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; const notes = annotationEditor(editor);
    const picker = fixture.debugElement.query(By.directive(FeatureSourcePickerComponent)).componentInstance as FeatureSourcePickerComponent;
    expect(picker.stats({ usesIntelligence: true })).toEqual([{ ability: 'INT', modifier: '+3', attack: '+5', save: 13 }]);
    expect(picker.stats({ customDc: 17, customToHit: -1 })).toEqual([{ ability: 'CUSTOM', modifier: '—', attack: '-1', save: 17 }]);
    editor.customName = 'Notes test'; editor.addCustom(); const feature = sheet.features![0]; notes.addNote(feature);
    const group = feature.notes![0]; group.tag = 'Tactics';
    notes.setNoteEntry(group, 0, 'First entry\nwith a second line'); notes.addNoteEntry(group); notes.setNoteEntry(group, 1, 'Second entry');
    expect(group.notes).toEqual(['First entry\nwith a second line', 'Second entry']);
    notes.removeNoteEntry(group, 0); expect(group.notes).toEqual(['Second entry']); expect(group.tag).toBe('Tactics');
    group.isEditable = false;
    notes.addNoteEntry(group); notes.noteDraft = 'Third entry'; notes.commitNote();
    expect(group.notes).toEqual(['Second entry', 'Third entry']); expect(group.isEditable).toBe(false);
    const repository = new IndexedDbCharacterRepository(); await repository.save(sheet, 0);
    expect((await repository.list()).find(entry => entry.id === sheet.character!.characterUuid)!.sheet.features![0].notes![0].isEditable).toBe(false);
  });

  it('separates all three types, keeps qualified class identities and bounds catalog pages', async () => {
    const data = await catalog();
    const page = await data.cache.searchCategory(data.revision.id, ['feat'], '', 30, 30);
    expect(page.total).toBe(45); expect(page.records).toHaveLength(15);
    const fighter = await data.cache.searchCategory(data.revision.id, ['classFeature', 'subclassFeature'], 'Training Fighter PHB');
    expect(fighter.total).toBe(2);
    const fixture = TestBed.createComponent(FeaturesEditorComponent); const sheet = featureSheet();
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; await editor.refreshContent();
    const classes = data.records.filter(r => r.kind === 'classFeature');
    for (const record of classes) editor.add(record);
    editor.add(classes[0]); expect(sheet.features).toHaveLength(2);
    expect(sheet.features![0].contentReference!.key).not.toBe(sheet.features![1].contentReference!.key);
    editor.selectedType = 'FEAT'; editor.add(data.records.find(r => r.kind === 'feat')!);
    editor.selectedType = 'OPTIONAL_FEATURE'; editor.add(data.records.find(r => r.kind === 'optionalfeature')!);
    expect(editor.selected).toHaveLength(1); expect(editor.selected[0].optionalFeatureEntity).toBeTruthy();
    editor.selectedType = 'FEAT'; expect(editor.selected[0].featEntity).toBeTruthy();
    editor.selectedType = 'CLASS_FEATURE'; expect(editor.selected).toHaveLength(2);
  });

  it('retains snapshots, editable notes and multiple independent uses through save and missing cache', async () => {
    const data = await catalog(); const sheet = featureSheet();
    const fixture = TestBed.createComponent(FeaturesEditorComponent); fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; const notes = annotationEditor(editor); await editor.refreshContent(); editor.add(data.records.find(r => r.kind === 'classFeature')!);
    const feature = sheet.features![0]; notes.addNote(feature); notes.setNoteEntry(feature.notes![0], 0, 'Remember this');
    notes.addNoteEntry(feature.notes![0]); notes.setNoteEntry(feature.notes![0], 1, 'Second note');
    for (const recovery of ['SHORT_REST', 'SHORT_REST_ONE', 'LONG_REST', 'MANUAL']) {
      notes.addUses(feature); const use = feature.uses!.at(-1)!;
      use.total = { kind: 'fixed', value: 3 }; use.used = 2; use.freeUsesRegainCondition = recovery;
    }
    feature.uses![0].total = { kind: 'fixed', value: 1 };
    const repository = new IndexedDbCharacterRepository(); await repository.save(sheet, 0);
    const saved = (await repository.list()).find(entry => entry.id === sheet.character!.characterUuid)!.sheet;
    expect(saved.features![0].notes![0].notes).toEqual(['Remember this', 'Second note']);
    expect(saved.features![0].uses![0].used).toBe(2);
    expect(saved.features![0].featureEntity!.entries).toEqual(['Selected description']);
    editor.revision.set(null); fixture.componentRef.setInput('sheet', saved); await fixture.whenStable();
    expect(editor.selected[0].notes![0].notes[0]).toBe('Remember this');
    notes.addNote(editor.selected[0]); notes.addUses(editor.selected[0]);
    expect(saved.features![0].notes).toHaveLength(2);
  });

  it('supports custom features and feature rest recovery without requiring content', async () => {
    const fixture = TestBed.createComponent(FeaturesEditorComponent); const sheet = featureSheet();
    sheet.character!.featureSources = [{ name: 'General', isGeneralFeatureSource: true }];
    fixture.componentRef.setInput('sheet', sheet); await fixture.whenStable();
    const editor = fixture.componentInstance; const notes = annotationEditor(editor); editor.selectedSource = 'General'; editor.selectedType = 'FEAT';
    editor.customName = 'Custom feat'; editor.customDescription = 'Private description'; editor.addCustom();
    const feature = sheet.features![0]; expect(feature.featureSourceName).toBe('General');
    notes.addUses(feature); feature.uses![0].total = { kind: 'fixed', value: 3 }; feature.uses![0].used = 3;
    feature.uses![0].freeUsesRegainCondition = 'SHORT_REST_ONE';
    TestBed.inject(RestService).performShortRest(sheet); expect(feature.uses![0].used).toBe(2);
    feature.uses![0].freeUsesRegainCondition = 'MANUAL';
    TestBed.inject(RestService).performLongRest(sheet); expect(feature.uses![0].used).toBe(2);
    expect(editor.entries(feature)).toEqual([{ text: 'Private description' }]);
  });
});
