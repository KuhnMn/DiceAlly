import { WizardLivePreview } from './wizard-live-preview';
import { creatorReview } from './creator-overview';
import { createFeatureEntry } from './feature-selection';
import { applyAbilityBonuses, setAbilityBonusesEnabled } from '../models/ability-score-bonuses';
import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { mapContent } from '../content/content-adapter';
import { ADAPTER_VERSION, DEFAULT_CONTENT_SOURCE, ImportRevision, sourceIdentity } from '../content/content.model';
import { IndexedDbContentCache } from '../content/content-cache';
import { emptyBasicCharacter, validateBasicInfo } from './basic-info';
import { IndexedDbCharacterRepository } from '../characters/indexeddb-character-repository';
import { toggleWizardRelease, WizardState } from './wizard-prefill';
import { matchesSubclass, previewClassWizard } from './class-wizard-preview';
import { ClassWizardComponent } from './class-wizard.component';
import { primaryWalkingSpeed, walkingSpeedFeet } from '../models/character-speed';
import { classDefinition } from '../content/class-adapter';
import { deriveClassFeatures } from '../rules/feature-rules';
import { refreshCharacterDescriptions } from './refresh-character-content';

function fixture() {
  const source = { ...DEFAULT_CONTENT_SOURCE, owner: 'class-wizard-test' };
  const revision: ImportRevision = { id: crypto.randomUUID(), namespace: 'development-local', source,
    sourceIdentity: sourceIdentity(source), commit: 'd'.repeat(40), adapterVersion: ADAPTER_VERSION, status: 'ready',
    createdAt: new Date().toISOString(), files: [], diagnostics: [], metrics: { bytes: 0, records: 12, elapsedMs: 0, mappedBytes: 0 } };
  const records = mapContent({
    class: [
      { name: 'Mage', source: 'TEST', hd: { number: 1, faces: 6 }, casterProgression: 'full', spellcastingAbility: 'int',
        proficiency: ['int', 'wis'], startingProficiencies: { weapons: ['simple'], skills: [{ choose: { from: ['arcana', 'history'], count: 1 } }] },
        classFeatures: ['Gift|Mage|TEST|1', 'Greater Gift|Mage|TEST|3'] },
      { name: 'Fighter', source: 'TEST', hd: { number: 1, faces: 10 }, proficiency: ['str', 'con'],
        multiclassing: { proficienciesGained: { weapons: ['martial'], armor: ['light'] } }, classFeatures: ['Training|Fighter|TEST|1'] },
      { name: 'Pact', source: 'TEST', hd: { number: 1, faces: 8 }, casterProgression: 'pact', spellcastingAbility: 'cha', classFeatures: [] },
    ],
    subclass: [{ name: 'School', shortName: 'School', source: 'TEST', className: 'Mage', classSource: 'TEST',
      subclassFeatures: ['School Gift|Mage|TEST|School|TEST|3'], additionalSpells: [{ ability: 'int', innate: { '3': { daily: { '1': ['Shield|TEST'] } } } }] }],
    classFeature: [
      { name: 'Gift', source: 'TEST', className: 'Mage', classSource: 'TEST', level: 1, entries: ['Gift description'] },
      { name: 'Greater Gift', source: 'TEST', className: 'Mage', classSource: 'TEST', level: 3 },
      { name: 'Training', source: 'TEST', className: 'Fighter', classSource: 'TEST', level: 1 },
    ],
    subclassFeature: [{ name: 'School Gift', source: 'TEST', className: 'Mage', classSource: 'TEST', subclassShortName: 'School', subclassSource: 'TEST', level: 3 }],
    spell: ['Shield', 'Spark'].map((name, position) => ({ name, source: 'TEST', level: position === 0 ? 1 : 0, school: 'A', entries: ['Spell description'], classes: { fromClassList: [{ name: 'Mage', source: 'TEST' }] } })),
    race: [{ name: 'Elf', source: 'TEST', speed: 25, darkvision: 60, languageProficiencies: [{ elvish: true }], entries: ['Species description'] }],
  }, 'wizard-fixture.json').records;
  // Materialized species are what the importer provides to the creator.
  records.push({ key: 'species-test', kind: 'species', name: 'Elf', publication: 'TEST', file: 'species.json', links: [],
    data: { name: 'Elf', source: 'TEST', speed: { walk: { number: 25 } }, darkvision: 60, languageProficiencies: [{ elvish: true }], entries: ['Species description'] } });
  const find = (kind: string, name: string) => records.find(record => record.kind === kind && record.name === name)!;
  const state: WizardState = { revisionId: revision.id, classes: [
    { selectionId: 'mage', classKey: find('class', 'Mage').key, subclassKey: find('subclass', 'School').key, level: 3, spellList: 'Mage', useSpellbook: true },
    { selectionId: 'fighter', classKey: find('class', 'Fighter').key, level: 1 },
  ], answers: {}, options: {}, baseline: [], protectedPaths: [] };
  const index = new Map(records.map(record => [record.key, record]));
  const sheet = emptyBasicCharacter(); sheet.abilityBonuses!.base.constitution = 14; applyAbilityBonuses(sheet);
  return { revision, records, find, state, index, sheet };
}

describe('Classic subclasses with revised classes', () => {
  function mixedFixture() {
    const f = fixture();
    const levels = [1, 2, 3, 6];
    const records = mapContent({
      class: ['PHB', 'XPHB'].map(source => ({ name: 'Wizard', source, edition: source === 'XPHB' ? 'one' : 'classic',
        hd: { number: 1, faces: 6 }, classFeatures: [`Basics|Wizard|${source}|1`] })),
      classFeature: ['PHB', 'XPHB'].map(source => ({ name: 'Basics', source, className: 'Wizard', classSource: source, level: 1 })),
      subclass: [{ name: 'Old School', shortName: 'School', source: 'TCE', edition: 'classic', className: 'Wizard', classSource: 'PHB',
        subclassFeatures: levels.map(level => `School Gift ${level}|Wizard|PHB|School|TCE|${level}`) }],
      subclassFeature: levels.map(level => ({ name: `School Gift ${level}`, source: 'TCE', className: 'Wizard', classSource: 'PHB',
        subclassShortName: 'School', subclassSource: 'TCE', level, entries: [`Gift at source level ${level}.`] })),
    }, 'mixed-edition.json').records;
    const parent = records.find(record => record.kind === 'class' && record.publication === 'XPHB')!;
    const classic = records.find(record => record.kind === 'class' && record.publication === 'PHB')!;
    const subclass = records.find(record => record.kind === 'subclass')!;
    const index = new Map(records.map(record => [record.key, record]));
    const state: WizardState = { ...f.state, classes: [{ selectionId: 'wizard', classKey: parent.key, subclassKey: subclass.key, level: 3 }], answers: {} };
    return { ...f, records, parent, classic, subclass, index, state };
  }

  it('offers an older subclass for its revised class while preserving exact ancestry checks', () => {
    const f = mixedFixture();
    expect(matchesSubclass(f.subclass, f.parent.key, f.index)).toBe(true);
    expect(matchesSubclass(f.subclass, f.classic.key, f.index)).toBe(true);
    expect(matchesSubclass(f.subclass, f.find('class', 'Fighter').key, new Map([...f.index, ...f.records.map(record => [record.key, record] as const)]))).toBe(false);
  });

  it('presents feature choices in the wizard and retains answers, IDs and notes across reopens and updates', () => {
    const f = mixedFixture();
    const root = f.records.find(record => record.kind === 'subclassFeature' && classDefinition(record).level === 1)!;
    const children = f.records.filter(record => record.kind === 'subclassFeature' && [2, 3].includes(classDefinition(record).level!));
    f.subclass.data['subclassFeatures'] = ['School Gift 1|Wizard|PHB|School|TCE|1'];
    root.data['entries'] = [{ type: 'options', name: 'Choose a gift', count: 1, entries: children.map(record => ({
      type: 'refSubclassFeature', subclassFeature: `${record.name}|Wizard|PHB|School|TCE|${classDefinition(record).level}`,
    })) }];
    const initial = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(initial.errors).toEqual([]); expect(initial.unresolved).toHaveLength(1);
    expect(initial.sheet.features!.filter(feature => children.some(record => record.name === feature.name))).toEqual([]);
    const choice = initial.unresolved[0];
    f.state.answers[choice.id] = [children[0].key];
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(first.unresolved).toEqual([]);
    const selected = first.sheet.features!.find(feature => feature.name === children[0].name)!;
    selected.notes = [{ tag: 'Keep', notes: ['Personal note'] }];
    expect(first.sheet.features!.some(feature => feature.name === children[1].name)).toBe(false);
    // The saved wizard state contains the confirmed choice; a new revision uses the same identity.
    const saved = JSON.parse(JSON.stringify(first.sheet));
    const next = previewClassWizard(saved, saved.creatorWizard, { ...f.revision, id: 'next-revision' }, f.index);
    expect(next.unresolved).toEqual([]);
    const retained = next.sheet.features!.find(feature => feature.name === selected.name)!;
    expect(retained.editorId).toBe(selected.editorId); expect(retained.notes).toEqual(selected.notes);
    f.state.options['features'] = false;
    expect(previewClassWizard(first.sheet, f.state, f.revision, f.index).choices.some(entry => entry.id === choice.id)).toBe(false);
    expect(f.state.answers[choice.id]).toEqual([children[0].key]);
    f.state.options['features'] = true;
    const fixture = TestBed.createComponent(ClassWizardComponent), wizard = fixture.componentInstance;
    fixture.componentRef.setInput('sheet', saved);
    for (const record of f.records) wizard.records.set(record.key, record);
    wizard.state = structuredClone(f.state); wizard.revision.set(f.revision);
    wizard.toggleChoice(choice, children[1].key);
    expect(wizard.proposal()!.unresolved).toEqual([]);
    expect(wizard.proposal()!.sheet.features!.some(feature => feature.name === children[1].name)).toBe(true);
    expect(wizard.state.answers[choice.id]).toEqual([children[1].key]);
    fixture.destroy();
  });

  it('offers legacy deferred subclass features at the next revised-class opportunity, never at level 3', () => {
    const f = mixedFixture();
    const root = f.records.find(record => record.kind === 'subclassFeature' && classDefinition(record).level === 1)!;
    root.data['isGainAtNextFeatureLevel'] = true;
    f.subclass.data['subclassFeatures'] = ['School Gift 1|Wizard|PHB|School|TCE|1'];
    const marker = mapContent({ classFeature: [{ name: 'Subclass Gift', source: 'XPHB', className: 'Wizard', classSource: 'XPHB', level: 6 }] }, 'markers.json').records[0];
    f.index.set(marker.key, marker);
    f.parent.data['classFeatures'] = [{ classFeature: 'Basics|Wizard|XPHB|1', gainSubclassFeature: true },
      { classFeature: 'Subclass Gift|Wizard|XPHB|6', gainSubclassFeature: true }];
    const early = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(early.errors).toEqual([]); expect(early.choices).toEqual([]);
    expect(early.sheet.features!.some(feature => feature.name === root.name)).toBe(false);
    f.state.classes[0].level = 6;
    const later = previewClassWizard(f.sheet, f.state, f.revision, f.index), choice = later.unresolved[0];
    expect(choice.label).toContain('Level 6');
    f.state.answers[choice.id] = [root.key];
    const selected = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(selected.sheet.features!.find(feature => feature.name === root.name)!.acquiredAtLevel).toBe(6);
    f.state.answers[choice.id] = [choice.candidates[1].value];
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet.features!.some(feature => feature.name === root.name)).toBe(false);
  });

  it('shows one choice per legacy subclass and keeps saved identities and feature grants intact', () => {
    const f = mixedFixture();
    const copy = mapContent({ subclass: [{ ...f.subclass.data, classSource: 'XPHB' }] }, 'mixed-edition.json').records[0];
    const component = TestBed.createComponent(ClassWizardComponent), wizard = component.componentInstance;
    component.componentRef.setInput('sheet', f.sheet);
    for (const record of [...f.records, copy]) wizard.records.set(record.key, record);
    wizard.sourceBooks.setSelection([]);
    const selection = { ...f.state.classes[0] };
    const before = JSON.stringify([...wizard.records.values()]);
    for (const selected of [f.subclass, copy]) {
      selection.subclassKey = selected.key;
      expect(wizard.subclasses(selection).map(record => record.key)).toEqual([selected.key]);
      expect(wizard.subclassChoices(selection).filter(option => option.value)).toHaveLength(1);
      for (const level of [3, 6]) {
        const result = previewClassWizard(f.sheet, { ...f.state, classes: [{ ...selection, level }] }, f.revision, wizard.records);
        expect(result.errors).toEqual([]);
        const added = result.sheet.features!.filter(feature => feature.source === 'TCE');
        expect(added.map(feature => feature.featureEntity!.level)).toEqual(level === 3 ? [3, 3, 3] : [3, 3, 3, 6]);
        expect(new Set(added.map(feature => feature.editorId)).size).toBe(added.length);
      }
    }
    selection.subclassKey = undefined;
    expect(wizard.subclasses(selection).map(record => record.key)).toEqual([copy.key]);
    wizard.sourceBooks.setSelection(['PHB']);
    expect(wizard.subclasses(selection)).toEqual([]);
    selection.subclassKey = f.subclass.key;
    expect(wizard.subclasses(selection).map(record => record.key)).toEqual([f.subclass.key]);
    selection.classKey = f.classic.key;
    expect(wizard.subclasses(selection).map(record => record.key)).toEqual([f.subclass.key]);
    expect(JSON.stringify([...wizard.records.values()])).toBe(before);
    component.destroy();
  });

  it('defers level 1 and 2 subclass features to level 3, keeps later levels and preserves source records', () => {
    const f = mixedFixture(), before = JSON.stringify(f.records);
    for (const [level, expected] of [[2, []], [3, [3, 3, 3]], [5, [3, 3, 3]], [6, [3, 3, 3, 6]]] as const) {
      f.state.classes[0].level = level;
      const result = previewClassWizard(f.sheet, f.state, f.revision, f.index);
      expect(result.errors).toEqual([]); expect(result.warnings).toEqual([]);
      expect(result.sheet.features!.filter(feature => feature.source === 'TCE').map(feature => feature.featureEntity!.level)).toEqual(expected);
      expect(result.sheet.features!.some(feature => feature.name === 'Basics')).toBe(true);
    }
    expect(JSON.stringify(f.records)).toBe(before);
    const derived = deriveClassFeatures(f.state.classes, { records: f.index, sourceIdentity: f.revision.sourceIdentity, revisionId: f.revision.id });
    expect(derived.canAccept).toBe(true);
    const early = derived.instances.find(instance => instance.snapshot.name === 'School Gift 1')!;
    expect(classDefinition(early.snapshot).level).toBe(1);
    expect(early.grants[0].level).toBe(3);
  });

  it('adds referenced subclass features in both editions and refreshes their descriptions without losing notes', async () => {
    const f = mixedFixture();
    const root = f.records.find(record => record.kind === 'subclassFeature' && classDefinition(record).level === 1)!;
    root.data['entries'] = [{ type: 'refSubclassFeature', subclassFeature: 'Star Map|Wizard|PHB|School|TCE|1' },
      { type: 'refSubclassFeature', subclassFeature: 'Starry Form|Wizard|PHB|School|TCE|1' }];
    const children = mapContent({ subclassFeature: ['Star Map', 'Starry Form'].map(name => ({ name, source: 'TCE',
      className: 'Wizard', classSource: 'PHB', subclassShortName: 'School', subclassSource: 'TCE', level: 1,
      entries: [`${name} description.`] })) }, 'stars.json').records;
    children.forEach(record => f.index.set(record.key, record));
    for (const [parent, level] of [[f.parent, 3], [f.classic, 1]] as const) {
      const state = { ...f.state, classes: [{ ...f.state.classes[0], classKey: parent.key, level }] };
      const result = previewClassWizard(f.sheet, state, f.revision, f.index);
      expect(result.errors).toEqual([]);
      const map = result.sheet.features!.find(feature => feature.name === 'Star Map')!;
      expect(map.featureEntity!.level).toBe(level);
      expect(result.sheet.features!.filter(feature => ['Star Map', 'Starry Form'].includes(feature.name))).toHaveLength(2);
      map.notes = [{ tag: 'Keep', notes: ['Personal map note'] }];
      const repeated = previewClassWizard(result.sheet, state, f.revision, f.index);
      expect(repeated.sheet.features!.find(feature => feature.name === 'Star Map')!.editorId).toBe(map.editorId);
      children[0].data['entries'] = ['Updated star map description.'];
      const refreshed = await refreshCharacterDescriptions(result.sheet, { get: async (_revision, key) => f.index.get(key) },
        { ...f.revision, id: 'updated-stars' });
      const updated = refreshed.sheet.features!.find(feature => feature.name === 'Star Map')!;
      expect(updated.featureEntity!.entries).toEqual(['Updated star map description.']);
      expect(updated.featureEntity!.level).toBe(level);
      expect(updated.editorId).toBe(map.editorId); expect(updated.notes).toEqual(map.notes);
      expect(updated.contentReference!.revisionId).toBe('updated-stars');
    }
  });

  it('keeps original acquisition levels when the same subclass uses its classic class', () => {
    const f = mixedFixture();
    f.state.classes[0] = { ...f.state.classes[0], classKey: f.classic.key, level: 2 };
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(result.errors).toEqual([]);
    expect(result.sheet.features!.filter(feature => feature.source === 'TCE').map(feature => feature.featureEntity!.level)).toEqual([1, 2]);
  });

  it('accepts synthetic legacy subclass copies that keep their original feature identities', () => {
    const f = mixedFixture();
    f.subclass.data['classSource'] = 'XPHB';
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(result.errors).toEqual([]);
    expect(result.sheet.features!.filter(feature => feature.source === 'TCE').map(feature => feature.featureEntity!.level)).toEqual([3, 3, 3]);
    expect(result.sheet.features!.find(feature => feature.name === 'School Gift 1')!.featureEntity!.classSource).toBe('PHB');
  });

  it('preserves level 3 acquisition after refreshing descriptions', async () => {
    const f = mixedFixture();
    const applied = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    const refreshed = await refreshCharacterDescriptions(applied, { get: async (_revision, key) => f.index.get(key) }, f.revision);
    const early = refreshed.sheet.features!.find(feature => feature.name === 'School Gift 1')!;
    expect(early.featureEntity!.level).toBe(3);
    expect(early.acquiredAtLevel).toBe(3);
    expect(early.featureEntity!.entries).toEqual(['Gift at source level 1.']);
  });
});

describe('Subclass-granted spell prefill', () => {
  it('imports prepared spells and ability-based innate uses together, with a minimum of one', () => {
    const f = fixture();
    f.find('subclass', 'School').data['additionalSpells'] = [{
      prepared: { '3': ['Spark|TEST'] },
      innate: { '9': { daily: { int: ['Shield|TEST'] } } },
    }];
    f.state.classes[0].level = 9;
    for (const [score, expected] of [[18, 4], [10, 1], [8, 1]]) {
      f.sheet.abilityBonuses!.base.intelligence = score;
      applyAbilityBonuses(f.sheet);
      const result = previewClassWizard(f.sheet, f.state, f.revision, f.index);
      expect(result.warnings).toEqual([]);
      expect(result.sheet.spells!.some(spell => spell.name === 'Spark')).toBe(true);
      expect(result.sheet.spells!.find(spell => spell.name === 'Shield' && spell.uses?.length)?.uses![0])
        .toMatchObject({ total: { kind: 'fixed', value: expected }, freeUsesRegainCondition: 'LONG_REST' });
    }
    f.state.classes[0].level = 8;
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet.spells!.some(spell => spell.name === 'Shield' && spell.uses?.length)).toBe(false);
  });
  it('imports counters and protects edited reminders until handed back', () => {
    const f=fixture(), record=f.index.get(f.state.classes[0].classKey)!;
    record.data['classTableGroups']=[{colLabels:['Psi Dice','Uses'],rows:Array.from({length:20},()=>[{type:'dice',toRoll:[{number:2,faces:6}]},3])}];
    const first=previewClassWizard(f.sheet,f.state,f.revision,f.index).sheet;
    expect(first.resources!.filter(resource=>resource.name==='Psi Dice')[0].note).toBe('2d6');
    expect(first.resources!.find(resource=>resource.name==='Uses')).toMatchObject({mode:'counter',total:{ kind: 'fixed', value: 3 },note:'',recovery:'LONG_REST'});
    expect(first.resources!.every(resource=>!resource.casting&&resource.recovery===(resource.mode==='note'?'NONE':'LONG_REST'))).toBe(true);
    expect(first.resources!.every(resource=>resource.features && resource.spells)).toBe(true);
    const resource=first.resources![0];resource.note='Personal note';
    const repeated=previewClassWizard(first,first.creatorWizard!,f.revision,f.index).sheet;
    expect(repeated.resources!.find(entry=>entry.id===resource.id)!.note).toBe('Personal note');
    toggleWizardRelease(repeated, ['resources',resource.id]);
    const reset = previewClassWizard(repeated,repeated.creatorWizard!,f.revision,f.index).sheet;
    expect(reset.resources!.find(entry=>entry.id===resource.id)!.note).toBe('2d6');
    expect(new Set(repeated.resources!.map(entry=>entry.id)).size).toBe(repeated.resources!.length);
  });

  it('imports selected Soulknife dice and counters at the selected level without inferring recovery', () => {
    const f = fixture();
    const rows = Array.from({ length: 20 }, (_, index) => index < 2 ? [0, 0]
      : [`{@dice D${index < 4 ? 6 : index < 10 ? 8 : index < 16 ? 10 : 12}}`, index < 4 ? 4 : index < 8 ? 6 : index < 12 ? 8 : index < 16 ? 10 : 12]);
    const records = mapContent({
      class: [{ name: 'Rogue', source: 'XPHB', hd: { number: 1, faces: 8 }, classFeatures: [] }],
      subclass: [{ name: 'Soulknife', shortName: 'Soulknife', source: 'XPHB', className: 'Rogue', classSource: 'XPHB', subclassFeatures: [],
        subclassTableGroups: [{ subclasses: [{ name: 'Soulknife', source: 'XPHB' }],
          colLabels: ['{@tip Die Size|Soulknife Energy Die Size}', '{@tip Number|Soulknife Energy Die Number}'], rows }] }],
    }, 'soulknife-resources.json').records;
    const index = new Map(records.map(record => [record.key, record]));
    const state: WizardState = { ...f.state, classes: [{ selectionId: 'rogue', level: 3,
      classKey: records.find(record => record.kind === 'class')!.key,
      subclassKey: records.find(record => record.kind === 'subclass')!.key }], answers: {} };
    for (const [level, die, count] of [[3, 'D6', '4'], [5, 'D8', '6'], [11, 'D10', '8'], [17, 'D12', '12']] as const) {
      state.classes[0].level = level;
      const result = previewClassWizard(f.sheet, state, f.revision, index).sheet;
      const sourceId = result.character!.featureSources!.find(source => source.name === 'Soulknife (XPHB)')!.editorId;
      expect(result.resources).toEqual([
        expect.objectContaining({ name: 'Soulknife Energy Die Size', note: die, sourceId, mode: 'note', total: { kind: 'fixed', value: 0 }, used: 0, recovery: 'NONE' }),
        expect.objectContaining({ name: 'Soulknife Energy Die Number', note: '', sourceId, mode: 'counter', total: { kind: 'fixed', value: Number(count) }, used: 0, recovery: 'LONG_REST' }),
      ]);
    }
  });

  it('copies explicit literal dice tags while skipping unmarked dice, prose and dynamic formulas', () => {
    const f = fixture();
    f.find('class', 'Mage').data['classTableGroups'] = [{
      colLabels: ['Die', 'Roll', 'Plain', 'Prose', 'Formula', 'Tagged Formula', 'Malformed'],
      rows: Array.from({ length: 20 }, () => ['{@dice d8}', '{@dice 2d6 + 1|Roll Dice}', 'd6',
        'Roll {@dice 1d6}', 'PB + 1', '{@dice 1d6 + PB}', '{@dice D6} extra']),
    }];
    f.state.options['resourceReminders'] = true;
    f.state.resourceImports = Object.fromEntries(previewClassWizard(f.sheet,f.state,f.revision,f.index).resourceColumns.map(column=>[column.id,{enabled:true}]));
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet.resources?.map(resource => [resource.name, resource.note]))
      .toEqual([['Die', 'd8'], ['Roll', '2d6 + 1']]);
  });

  it('hints at manual, fixed and partial proficiency picks without marking a choice as its own duplicate', () => {
    const f = fixture();
    f.sheet.character!.proficiencies = { skills: { HISTORY: 'EXPERTISE', RELIGION: 'NONE' } };
    f.state.customBackgroundName = 'Trail Guide';
    f.state.speciesKey = 'species-test';
    f.find('species', 'Elf').data['skillProficiencies'] = [{ perception: true }];
    const run = (sheet = f.sheet) => previewClassWizard(sheet, f.state, f.revision, f.index);
    const first = run();
    const mage = first.choices.find(c => c.label === 'Mage: skill proficiencies')!;
    const background = first.choices.find(c => c.label === 'Trail Guide: skill proficiencies')!;
    const hint = (result: typeof first, id: string, value: string) =>
      result.choices.find(c => c.id === id)!.candidates.find(candidate => candidate.value === value)!.takenBy;
    expect(hint(first, mage.id, 'history')).toBe('Manual · Expertise');
    expect(hint(first, background.id, 'religion')).toBeUndefined();
    expect(hint(first, background.id, 'perception')).toBe('Elf');
    f.state.answers[background.id] = ['arcana'];
    expect(hint(run(), mage.id, 'arcana')).toBe('Trail Guide');
    f.state.answers[background.id] = ['arcana', 'medicine'];
    const applied = run().sheet;
    expect(hint(run(applied), background.id, 'arcana')).toBeUndefined();
    f.state.answers[mage.id] = ['arcana'];
    const double = run();
    expect(double.sheet.character!.proficiencies!.skills!['ARCANA']).toBe('EXPERTISE');
    const origins = double.sheet.creatorWizard!.baseline.find(e => e.path.at(-1) === 'ARCANA')!.origins!;
    expect(origins.map(o => o.label)).toEqual(['Mage (TEST)', 'Trail Guide']);
    expect(origins.map(o => o.rank)).toEqual([1, 2]);
    expect(double.choices.find(c => c.id === background.id)!.candidates.find(c => c.value === 'arcana')!.expertise).toBe(true);
    f.state.answers[background.id] = [];
    expect(run(double.sheet).sheet.character!.proficiencies!.skills!['ARCANA']).toBe('PROFICIENT');
    expect(hint(run(applied), mage.id, 'arcana')).toBeUndefined();
  });

  it('offers all 18 skills for a custom background and applies two distinct choices', () => {
    const f = fixture();
    f.state.customBackgroundName = 'Trail Guide';
    const preview = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    const choice = preview.unresolved.find(entry => entry.label === 'Trail Guide: skill proficiencies')!;
    expect(choice.count).toBe(2);
    expect(choice.candidates).toHaveLength(18);

    f.state.answers[choice.id] = ['survival', 'survival'];
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).unresolved.some(entry => entry.id === choice.id)).toBe(true);

    f.state.answers[choice.id] = ['survival', 'medicine'];
    const applied = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(applied.sheet.character?.proficiencies?.skills).toMatchObject({ SURVIVAL: 'PROFICIENT', MEDICINE: 'PROFICIENT' });
    expect(applied.unresolved.some(entry => entry.id === choice.id)).toBe(false);
    expect(applied.sheet.creatorWizard?.answers[choice.id]).toEqual(['survival', 'medicine']);
    f.state.options['proficiencies'] = false;
    const manual = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(manual.choices.some(entry => entry.id === choice.id)).toBe(false);
    expect(manual.sheet.character?.proficiencies?.skills?.['SURVIVAL']).toBeUndefined();
  });

  it('offers background proficiencies and a feature source while preserving unrelated manual setup', () => {
    const f = fixture(); f.state.classes = []; setAbilityBonusesEnabled(f.sheet, false);
    const record = mapContent({ background: [{ name: 'Sage', source: 'TEST', entries: ['Reference'],
      skillProficiencies: [{ arcana: true, choose: { from: ['history', 'religion'], count: 1 } }],
      languageProficiencies: [{ elvish: true }], feats: [{ 'alert|phb': true }], ability: [{ int: 2 }], additionalSpells: [{ known: { '1': ['Shield|TEST'] } }],
    }] }, 'backgrounds.json').records[0];
    f.sheet.background = { name: record.name, source: record.publication, entity: record.data, contentReference: {
      key: record.key, sourceIdentity: f.revision.sourceIdentity, revisionId: f.revision.id, commit: f.revision.commit,
    } };
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).choices.some(choice => choice.ownerKey === record.key)).toBe(false);
    f.index.set(record.key, record); f.state.backgroundKey = record.key;
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    const choice = first.choices.find(choice => choice.ownerKey === record.key)!;
    expect(choice.label).toBe('Sage: skill proficiencies');
    f.state.answers[choice.id] = ['history'];
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(result.sheet.character!.proficiencies!.skills).toMatchObject({ ARCANA: 'PROFICIENT', HISTORY: 'PROFICIENT' });
    expect(result.sheet.character!.proficiencies!.languages).toContain('Elvish');
    expect(result.sheet.background).toEqual(f.sheet.background);
    expect(result.sheet.character!.featureSources).toContainEqual(expect.objectContaining({ name: 'Sage (TEST)', isGeneralFeatureSource: true }));
    expect(result.sheet.features ?? []).toHaveLength(0); expect(result.sheet.spells ?? []).toHaveLength(0);
    expect(result.sheet.character!.abilityScores).toEqual(f.sheet.character!.abilityScores);
    expect(result.sheet.inventory ?? []).toHaveLength(0);
    setAbilityBonusesEnabled(f.sheet, true);
    const automatic = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(automatic.abilityBonuses!.base.intelligence).toBe(10);
    expect(automatic.character!.abilityScores!.intelligence).toBe(12);
    expect(automatic.character!.abilityScores!.constitution).toBe(14);
  });
  it('adds background feats with stable identities, spell grants and a source, including custom backgrounds', () => {
    const f = fixture(); f.state.classes = [];
    const extra = mapContent({
      background: [{ name: 'Sage', source: 'XPHB', feats: [{ 'magic initiate|xphb': true }], entries: [] }],
      feat: [{ name: 'Magic Initiate', source: 'XPHB', category: 'O', entries: [], additionalSpells: [{ known: { '1': ['Spark|TEST'] } }] }],
    }, 'background-feats.json').records;
    extra.forEach(record => f.index.set(record.key, record));
    f.state.backgroundKey = extra.find(record => record.kind === 'background')!.key;
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(first.sheet.features).toHaveLength(1);
    expect(first.sheet.features![0]).toMatchObject({ name: 'Magic Initiate', featureType: 'FEAT', featureSourceName: 'Sage (XPHB)' });
    expect(first.sheet.spells).toContainEqual(expect.objectContaining({ name: 'Spark', castingSourceName: 'Sage (XPHB)', listType: 'PREPARED' }));
    const again = previewClassWizard(first.sheet, first.sheet.creatorWizard!, f.revision, f.index);
    expect(again.sheet.features).toEqual(first.sheet.features);
    expect(again.sheet.character!.featureSources).toEqual(first.sheet.character!.featureSources);
    delete f.state.backgroundKey; f.state.customBackgroundName = 'Custom Scholar';
    const custom = previewClassWizard(first.sheet, { ...first.sheet.creatorWizard!, backgroundKey: undefined, customBackgroundName: 'Custom Scholar' }, f.revision, f.index);
    expect(custom.sheet.character!.featureSources).toContainEqual(expect.objectContaining({ name: 'Custom Scholar', isGeneralFeatureSource: true }));
    f.state.options['features'] = false;
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet.character!.featureSources ?? []).toEqual([]);
  });

  it('learns subclass spells in the parent spellbook while retaining explicit preparations and free casts', () => {
    const f = fixture();
    f.state.classes = [f.state.classes[0]];
    f.find('subclass', 'School').data['additionalSpells'] = [{
      known: { '3': ['Shield|TEST'] }, prepared: { '3': ['Spark|TEST'] },
      innate: { '3': { daily: { '1': ['Shield|TEST'] } } },
    }];
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(first.sheet.spells).toContainEqual(expect.objectContaining({ name: 'Shield', listType: 'SPELLBOOK', castingSourceName: 'Mage (TEST)' }));
    expect(first.sheet.spells).not.toContainEqual(expect.objectContaining({ name: 'Shield', listType: 'PREPARED', castingSourceName: 'Mage (TEST)' }));
    expect(first.sheet.spells).toContainEqual(expect.objectContaining({ name: 'Spark', listType: 'PREPARED', castingSourceName: 'School (TEST)' }));
    expect(first.sheet.spells).toContainEqual(expect.objectContaining({ name: 'Shield', listType: 'PREPARED', castingSourceName: 'School (TEST)', uses: [expect.objectContaining({ total: { kind: 'fixed', value: 1 } })] }));
    expect(previewClassWizard(first.sheet, first.sheet.creatorWizard!, f.revision, f.index).sheet.spells).toEqual(first.sheet.spells);
    f.state.classes[0].useSpellbook = false;
    const normal = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(normal.sheet.spells!.some(spell => spell.listType === 'SPELLBOOK')).toBe(false);
  });
  it('replaces display selections while preserving custom class text, without taking editor rows as wizard inputs', () => {
    const f = fixture();
    f.sheet.classes = [{ name: 'Storyteller', subclass: 'Lorekeeper', level: 2, custom: true },
      { name: 'Display-only class', level: 8, classKey: 'display-only' }];
    f.sheet.background = { name: 'Editor background' };
    const before = structuredClone(f.sheet);
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(first.sheet.background).toBeUndefined();
    expect(first.sheet.classes!.map(entry => entry.name)).toEqual(['Storyteller', 'Mage', 'Fighter']);
    expect(first.sheet.classes![0]).toEqual(before.classes![0]);
    expect(first.sheet.character!.level).toBe(6);
    expect(f.sheet).toEqual(before);
    expect(first.changes.some(change => change.path[0] === 'background' && change.action === 'Remove')).toBe(true);
    f.state.customBackgroundName = 'Wizard custom background';
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet.background).toEqual({ name: 'Wizard custom background' });
    expect(f.state.classes.map(entry => entry.classKey)).not.toContain('display-only');
  });
  it('finishes revised Soulknife Rogue selections while retaining its exact filtered weapon grant', () => {
    const f = fixture();
    const filter = 'type=martial weapon|property=light;finesse';
    const records = mapContent({
      class: [{ name: 'Rogue', source: 'XPHB', hd: { number: 1, faces: 8 }, classFeatures: [],
        startingProficiencies: {
          weaponProficiencies: [{ simple: true, all: { fromFilter: filter } }],
          toolProficiencies: [{ "thieves' tools": true }],
          skills: [{ choose: { from: ['acrobatics', 'athletics', 'deception', 'insight', 'stealth'], count: 4 } }],
        } }],
      subclass: [{ name: 'Soulknife', shortName: 'Soulknife', source: 'XPHB', className: 'Rogue', classSource: 'XPHB', subclassFeatures: [] }],
    }, 'soulknife-fixture.json').records;
    const index = new Map(records.map(record => [record.key, record]));
    const state: WizardState = { ...f.state, classes: [{ selectionId: 'rogue', level: 3,
      classKey: records.find(record => record.kind === 'class')!.key,
      subclassKey: records.find(record => record.kind === 'subclass')!.key }], answers: {} };
    const pending = previewClassWizard(f.sheet, state, f.revision, index);
    const skill = pending.choices.find(choice => choice.label === 'Rogue: skill proficiencies')!;
    expect(pending.unresolved).toContain(skill);
    state.answers[skill.id] = skill.candidates.slice(0, 4).map(candidate => candidate.value);
    const completed = previewClassWizard(f.sheet, state, f.revision, index);
    expect(completed.unresolved).toEqual([]);
    expect(completed.warnings).toEqual([]);
    expect(completed.errors).toEqual([]);
    expect(completed.sheet.character!.proficiencies!.simpleWeapons).toBe(true);
    expect(completed.sheet.character!.proficiencies!.martialWeapons).not.toBe(true);
    expect(completed.sheet.character!.proficiencies!.custom).toContain('Martial Weapons with the Light or Finesse Property');
    expect(completed.sheet.character!.proficiencies!.custom!.join(' ')).not.toContain('type=');
    const repeated = previewClassWizard(completed.sheet, completed.sheet.creatorWizard!, f.revision, index);
    expect(repeated.sheet.character!.proficiencies!.custom).toEqual(completed.sheet.character!.proficiencies!.custom);
    expect(completed.sheet.character!.proficiencies!.tools!["Thieves' tools"]).toBe(true);
  });
  it('labels multiclass Bard choices and completes its structured skill and instrument grants', () => {
    const f = fixture();
    const extra = mapContent({
      class: [{ name: 'Fighter', source: 'XPHB', hd: { number: 1, faces: 10 }, classFeatures: [] },
        { name: 'Bard', source: 'XPHB', hd: { number: 1, faces: 8 }, classFeatures: [],
          multiclassing: { proficienciesGained: { skills: [{ choose: { from: ['arcana', 'perception'], count: 1 } }],
            tools: ['Choose one {@item Musical Instrument|XPHB}'], toolProficiencies: [{ anyMusicalInstrument: 1 }] } } }],
      item: [{ name: 'Lute', source: 'XPHB', type: 'INS|XPHB' }, { name: 'Flute', source: 'XPHB', type: 'INS|XPHB' },
        { name: 'Dice Set', source: 'XPHB', type: 'GS|XPHB' },
        { name: 'Lute', source: 'PHB', type: 'INS' }],
    }, 'bard-fixture.json').records;
    const records = new Map(extra.map(record => [record.key, record]));
    const state: WizardState = { revisionId: f.revision.id, classes: ['Fighter', 'Bard'].map(name => ({
      selectionId: name, level: 1, classKey: extra.find(record => record.kind === 'class' && record.name === name)!.key,
    })), answers: {}, options: {}, baseline: [], protectedPaths: [] };
    const initial = previewClassWizard(emptyBasicCharacter(), state, f.revision, records, ['XPHB']);
    const skill = initial.choices.find(choice => choice.label === 'Bard: skill proficiencies')!;
    const tool = initial.choices.find(choice => choice.label === 'Bard: tool proficiencies')!;
    expect(skill.searchable).toBe(false); expect(tool.searchable).toBe(false);
    expect(tool.candidates.map(candidate => candidate.label).sort()).toEqual(['Flute (XPHB)', 'Lute (XPHB)']);
    expect(previewClassWizard(emptyBasicCharacter(), state, f.revision, records).choices
      .find(choice => choice.id === tool.id)!.candidates).toHaveLength(3);
    const excluded = previewClassWizard(emptyBasicCharacter(), state, f.revision, records, ['OTHER']);
    expect(excluded.unresolved.some(choice => choice.id === tool.id && !choice.candidates.length)).toBe(true);
    state.answers[skill.id] = ['perception'];
    state.answers[tool.id] = [tool.candidates.find(candidate => candidate.label === 'Lute (XPHB)')!.value];
    const filteredAnswer = previewClassWizard(emptyBasicCharacter(), state, f.revision, records, ['PHB']);
    expect(filteredAnswer.unresolved.some(choice => choice.id === tool.id)).toBe(true);
    expect(filteredAnswer.sheet.character!.proficiencies!.tools?.['Lute (XPHB)']).toBeUndefined();
    const completed = previewClassWizard(emptyBasicCharacter(), state, f.revision, records);
    expect(completed.unresolved).toEqual([]); expect(completed.warnings).toEqual([]);
    expect(completed.sheet.character!.proficiencies!.skills!['PERCEPTION']).toBe('PROFICIENT');
    expect(completed.sheet.character!.proficiencies!.tools!['Lute (XPHB)']).toBeTruthy();
    state.answers[skill.id] = ['arcana'];
    expect(previewClassWizard(emptyBasicCharacter(), state, f.revision, records).unresolved).toEqual([]);
  });
  it('combines explicit memberships with older class lists without preparing or duplicating spells', () => {
    const f = fixture();
    const member = { class: { name: 'Fighter', source: 'XPHB' },
      subclass: { name: 'Knight', shortName: 'K', source: 'XPHB' } };
    const rows = mapContent({
      class: [{ name: 'Fighter', source: 'XPHB', hd: { number: 1, faces: 10 }, classFeatures: [] }],
      subclass: [{ name: 'Knight', shortName: 'K', source: 'XPHB', className: 'Fighter', classSource: 'XPHB',
        casterProgression: '1/3', spellcastingAbility: 'int', subclassFeatures: [],
        additionalSpells: [{ expanded: { '3': ['Shared|XPHB'] } }] }],
      spell: [
        { name: 'Shared', classes: { fromSubclass: [member], fromClassList: [{ name: 'Wizard', source: 'XPHB' }] } },
        { name: 'Knight only', classes: { fromSubclass: [member] } },
        { name: 'Wrong edition', classes: { fromSubclass: [{ ...member, subclass: { ...member.subclass, source: 'PHB' } }] } },
        { name: 'Too high', level: 2, classes: { fromSubclass: [member] } },
        { name: 'Older book', source: 'XGE', classes: { fromClassListVariant: [{ name: 'Wizard', source: 'PHB' }] } },
      ].map(spell => ({ source: 'XPHB', level: 1, ...spell })),
    }, 'class-membership.json').records;
    const records = new Map(rows.map(row => [row.key, row]));
    f.state.classes = [{ selectionId: 'fighter', classKey: rows.find(row => row.kind === 'class')!.key,
      subclassKey: rows.find(row => row.kind === 'subclass')!.key, level: 3, spellList: 'Wizard' }];
    const preview = (books: string[] = []) => previewClassWizard(f.sheet, f.state, f.revision, records, books);
    const result = preview();
    expect(result.errors).toEqual([]);
    expect(result.sheet.spells!.map(spell => spell.name).sort()).toEqual(['Knight only', 'Older book', 'Shared']);
    expect(result.sheet.spells!.every(spell => spell.listType === 'KNOWN' && spell.castingSourceName === 'Knight (XPHB)')).toBe(true);
    expect(result.castingDetails.get('fighter')).toMatchObject({ automatic: [{ source: 'Knight (XPHB)', count: 2 }], extra: 1 });
    expect(preview(['XPHB']).sheet.spells).toHaveLength(2);
    f.state.classes[0].spellList = '';
    expect(preview().sheet.spells).toHaveLength(2);
    f.state.classes[0].level = 2;
    expect(preview().sheet.spells ?? []).toEqual([]);
  });

  it('reads homebrew spell IDs, qualified lists and school-restricted groups without bypassing visibility', () => {
    const f = fixture();
    const rows = mapContent({
      class: [{ name: 'Scholar', source: 'HB', hd: { number: 1, faces: 6 }, casterProgression: 'full', classFeatures: [],
        classSpells: ['Light', 'Flame|HB', { className: 'Mage', classSource: 'PHB' },
          { groupName: 'Study', groupSource: 'HB', spellSchools: ['A'] }] }],
      spell: [
        { name: 'Light', source: 'PHB' }, { name: 'Light', source: 'XPHB' }, { name: 'Flame' },
        { name: 'Borrowed', classes: { fromClassList: [{ name: 'Mage', source: 'PHB' }] } },
        { name: 'Wrong list', classes: { fromClassList: [{ name: 'Mage', source: 'XPHB' }] } },
        { name: 'Ward', school: 'A', groups: [{ name: 'Study', source: 'HB' }] },
        { name: 'Other', school: 'V', groups: [{ name: 'Study', source: 'HB' }] },
      ].map(spell => ({ source: 'HB', level: 1, ...spell })),
    }, 'homebrew-list.json').records;
    const records = new Map(rows.map(row => [row.key, row]));
    f.state.classes = [{ selectionId: 'scholar', classKey: rows.find(row => row.kind === 'class')!.key, level: 1 }];
    const result = previewClassWizard(f.sheet, f.state, f.revision, records);
    expect(result.sheet.spells!.map(spell => spell.name).sort()).toEqual(['Borrowed', 'Flame', 'Light', 'Ward']);
    const filtered = previewClassWizard(f.sheet, f.state, f.revision, records, ['HB'], [], record => record.name !== 'Ward');
    expect(filtered.sheet.spells!.map(spell => spell.name).sort()).toEqual(['Borrowed', 'Flame']);
  });

  it('readies Arcane Trickster Mage Hand while expanded Wizard spells stay Known only', () => {
    const f = fixture();
    const extra = mapContent({
      class: [{ name: 'Rogue', source: 'XPHB', hd: { number: 1, faces: 8 }, classFeatures: [] }],
      subclass: [{ name: 'Arcane Trickster', shortName: 'Arcane Trickster', source: 'XPHB', className: 'Rogue', classSource: 'XPHB',
        casterProgression: '1/3', spellcastingAbility: 'int', subclassFeatures: [], additionalSpells: [{
          known: { '3': ['mage hand|xphb#c'] }, expanded: { '3': [{ all: 'level=0|class=Wizard' }, { all: 'level=1|class=Wizard' }] },
        }] }],
      spell: [{ name: 'Mage Hand', source: 'XPHB', level: 0 }, { name: 'Light', source: 'XPHB', level: 0 },
        { name: 'Shield', source: 'XPHB', level: 1 }].map(spell => ({ ...spell, classes: { fromClassList: [{ name: 'Wizard', source: 'XPHB' }] } })),
    }, 'rogue-fixture.json').records;
    const records = new Map(extra.map(record => [record.key, record]));
    const state: WizardState = { revisionId: f.revision.id, classes: [{ selectionId: 'rogue', level: 3,
      classKey: extra.find(record => record.kind === 'class')!.key, subclassKey: extra.find(record => record.kind === 'subclass')!.key }],
      answers: {}, options: {}, baseline: [], protectedPaths: [] };
    const result = previewClassWizard(emptyBasicCharacter(), state, f.revision, records);
    expect(result.errors).toEqual([]);
    expect(result.sheet.spells!.filter(spell => spell.name === 'Mage Hand').map(spell => spell.listType).sort()).toEqual(['KNOWN', 'PREPARED']);
    expect(result.sheet.spells!.find(spell => spell.name === 'Mage Hand' && spell.listType === 'PREPARED')!.castingSourceName).toBe('Arcane Trickster (XPHB)');
    expect(result.sheet.spells!.filter(spell => spell.name !== 'Mage Hand').every(spell => spell.listType === 'KNOWN')).toBe(true);
    expect(result.castingDetails.get('rogue')).toEqual({ source: 'Arcane Trickster (XPHB)', ability: 'INT',
      progression: '1/3 caster', automatic: [{ source: 'Arcane Trickster (XPHB)', count: 3 }], extra: 0 });
    state.classes[0].spellList = 'Wizard';
    const overlapping = previewClassWizard(emptyBasicCharacter(), state, f.revision, records);
    expect(overlapping.castingDetails.get('rogue')).toEqual(result.castingDetails.get('rogue'));
    expect(overlapping.sheet.spells).toHaveLength(result.sheet.spells!.length);
    delete state.classes[0].spellList;
    state.classes[0].level = 2;
    expect(previewClassWizard(emptyBasicCharacter(), state, f.revision, records).sheet.spells ?? []).toEqual([]);
  });
});

describe('Optional class wizard prefill', () => {
  it('excludes new reprinted spell-list suggestions but retains existing spells and explicit subclass grants', () => {
    const f = fixture();
    f.find('spell', 'Spark').data['isReprinted'] = true;
    f.find('spell', 'Shield').data['isReprinted'] = true;
    const visible = (record: import('../content/content.model').ContentRecord) => record.data['isReprinted'] !== true;
    const filtered = previewClassWizard(f.sheet, f.state, f.revision, f.index, [], [], visible);
    expect(filtered.sheet.spells!.some(spell => spell.name === 'Spark')).toBe(false);
    expect(filtered.sheet.spells!.some(spell => spell.name === 'Shield' && spell.listType === 'PREPARED')).toBe(true);
    const all = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    const retained = previewClassWizard(all, all.creatorWizard!, f.revision, f.index, [], [], visible);
    expect(retained.sheet.spells!.some(spell => spell.name === 'Spark' && spell.listType === 'KNOWN')).toBe(true);
  });

  beforeEach(() => { localStorage.setItem('ally-creator-source-books', '[]'); TestBed.configureTestingModule({ providers: [provideRouter([])] }); });

  it('restores a removed class with its draft rolls and stable grants after applying again', () => {
    const f = fixture();
    const sheet = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    const component = TestBed.createComponent(ClassWizardComponent);
    component.componentRef.setInput('sheet', sheet);
    const wizard = component.componentInstance;
    f.index.forEach((value, key) => wizard.records.set(key, value));
    wizard.state = structuredClone(sheet.creatorWizard!);
    wizard.revision.set(f.revision);
    const mage = wizard.state.classes[0];
    mage.hpLevels = { 2: { mode: 'custom', value: 3 } };
    wizard.removeClass(0);
    wizard.addClass();
    wizard.selectClass(wizard.state.classes[1], mage.classKey);
    wizard.moveClass(1, -1);
    expect(wizard.state.classes[0]).toEqual(mage);
    const next = wizard.proposal()!.sheet;
    expect(next.features).toEqual(sheet.features);
    const rebuilt = structuredClone(next.creatorWizard!);
    rebuilt.classes[0].selectionId = 'fresh-row';
    const again = previewClassWizard(next, rebuilt, f.revision, f.index).sheet;
    expect(again.features).toEqual(sheet.features);
    expect(again.character!.featureSources).toEqual(sheet.character!.featureSources);
    expect(again.creatorWizard!.classes[0].selectionId).toBe(mage.selectionId);
    component.destroy();
  });

  it('recognizes a manual library feature under another source without doubling CON or taking ownership', () => {
    const f = fixture(), gift = f.find('classFeature', 'Gift');
    gift.data['ability'] = [{ con: 2 }];
    const manual = createFeatureEntry(gift, f.revision, { sourceName: 'My Mage' });
    manual.notes = [{ tag: 'Mine', notes: ['Keep'] }];
    f.sheet.features = [manual];
    f.sheet.character!.featureSources = [{ name: 'My Mage', editorId: 'mine', isGeneralFeatureSource: true }];
    applyAbilityBonuses(f.sheet);
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(first.notices.join()).toContain('My Mage');
    const again = previewClassWizard(first.sheet, first.sheet.creatorWizard!, f.revision, f.index);
    expect(again.sheet.features!.filter(feature => feature.name === 'Gift')).toEqual([manual]);
    expect(again.sheet.character!.abilityScores!.constitution).toBe(16);
    expect(again.sheet.character!.maxHp).toBe(32);
    expect(f.sheet.features).toHaveLength(1);
    manual.contentReference!.sourceIdentity = 'different-library';
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet.features!.filter(x => x.name === 'Gift')).toHaveLength(2);
  });

  it('uses the retained species for all dependent grants, even when species prefill is disabled', () => {
    const f = fixture();
    f.sheet.species = { name: 'Human', source: 'Custom', userAdded: true, editorId: 'mine' };
    f.state.speciesKey = 'species-test';
    f.index.get('species-test')!.data['additionalSpells'] = [{ ability: 'int', innate: { '1': ['Spark|TEST'] } }];
    for (const enabled of [false, true]) {
      f.state.options['species'] = enabled;
      const saved = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
      expect(saved.species).toEqual(f.sheet.species);
      expect(saved.creatorWizard!.speciesKey).toBeUndefined();
      expect(saved.character!.senses!['Darkvision']).toBeUndefined();
      expect(saved.character!.proficiencies!.languages ?? []).not.toContain('Elvish');
      expect(saved.spells!.some(entry => entry.castingSourceName === 'Elf (TEST)')).toBe(false);
      expect(walkingSpeedFeet(saved.character!.speeds)).toBe(30);
    }
    const elf = previewClassWizard(f.sheet, f.state, f.revision, f.index, [], ['species']).sheet;
    expect(elf.species!.name).toBe('Elf');
    expect(elf.character!.proficiencies!.languages).toContain('Elvish');
    expect(elf.spells!.some(entry => entry.castingSourceName === 'Elf (TEST)')).toBe(true);
    elf.species!.notes = [{ tag: 'Mine', notes: ['Elf only'] }];
    const t = structuredClone(elf.creatorWizard!);
    const other = { ...f.index.get('species-test')!, key: 'other', name: 'Other', data: { name: 'Other', source: 'TEST', speed: 35, entries: [] } };
    f.index.set(other.key, other);
    t.speciesKey = other.key;
    const kept = previewClassWizard(elf, t, f.revision, f.index);
    expect(kept.sheet.species!.name).toBe('Other');
    expect(kept.sheet.species!.notes).toEqual([]);
    expect(kept.notices.join()).toContain('Elf');
    expect(walkingSpeedFeet(kept.sheet.character!.speeds)).toBe(35);
  });

  it('reuses validated spell memberships during UI checks while still respecting source filters', () => {
    const f = fixture(), component = TestBed.createComponent(ClassWizardComponent);
    component.componentRef.setInput('sheet', f.sheet);
    const wizard = component.componentInstance, spell = f.find('spell', 'Shield');
    const definition = spell.spellDefinition;
    let reads = 0;
    Object.defineProperty(spell, 'spellDefinition', { configurable: true, get: () => { reads++; return definition; } });
    wizard.records.set(spell.key, spell);
    expect(wizard.spellLists).toEqual(['Mage']);
    const initialReads = reads;
    expect(initialReads).toBeGreaterThan(0);
    expect(wizard.spellLists).toEqual(['Mage']);
    expect(wizard.spellListChoices.map(option => option.value)).toEqual(['', 'Mage']);
    expect(reads).toBe(initialReads);
    wizard.sourceBooks.setSelection(['OTHER']);
    expect(wizard.spellLists).toEqual([]);
    wizard.sourceBooks.setSelection(['TEST']);
    expect(wizard.spellLists).toEqual(['Mage']);
    expect(reads).toBe(initialReads);
    wizard.records.delete(spell.key);
    expect(wizard.spellLists).toEqual([]);
    wizard.records.set(spell.key, spell);
    expect(wizard.spellLists).toEqual(['Mage']);
    wizard.records.clear();
    expect(wizard.spellLists).toEqual([]);
    component.destroy();
  });

  it('recomputes HP from the current draft and leaves the protected value unchanged', async () => {
    const f = fixture();
    const cache = new IndexedDbContentCache();
    await cache.stage({...f.revision,status:'staging'}); await cache.put(f.revision.id,f.records); await cache.activate(f.revision);
    const choice = previewClassWizard(f.sheet,f.state,f.revision,f.index).choices.find(c => c.label === 'Mage: skill proficiencies')!;
    f.state.answers[choice.id] = ['arcana'];
    const sheet = previewClassWizard(f.sheet,f.state,f.revision,f.index).sheet;
    sheet.character!.maxHp = 88;
    const preview = TestBed.runInInjectionContext(() => new WizardLivePreview());
    const first = await preview.hint(sheet, ['character', 'maxHp']);
    expect(first.text).toContain('28');
    expect(first.origins?.map(o => o.label)).toEqual(['Mage','Fighter']);
    sheet.classes![0].level++;
    preview.invalidate();
    const next = await preview.hint(sheet, ['character', 'maxHp']);
    expect(next.text).toContain('34');
    expect(sheet.character!.maxHp).toBe(88);
  });

  it('seeds current resource settings once on opening and keeps wizard edits through later level previews', async () => {
    const f=fixture();
    f.find('class','Mage').data['classTableGroups']=[{colLabels:['Points'],rows:Array.from({length:20},(_,index)=>[index+1])}];
    f.state.options['resourceReminders']=true;
    const column=previewClassWizard(f.sheet,f.state,f.revision,f.index).resourceColumns[0];
    f.state.resourceImports={[column.id]:{enabled:true,name:'Previous name',recovery:'LONG_REST'}};
    const sheet=previewClassWizard(f.sheet,f.state,f.revision,f.index).sheet;
    Object.assign(sheet.resources![0],{name:'Editor name',recovery:'SHORT_REST',total:{kind:'fixed',value:99},used:2});
    const cache=new IndexedDbContentCache();
    await cache.stage({...f.revision,status:'staging'});await cache.put(f.revision.id,f.records);await cache.activate(f.revision);
    await cache.saveSource('development-local',f.revision.source);
    const component=TestBed.createComponent(ClassWizardComponent);component.componentRef.setInput('sheet',sheet);
    component.detectChanges();await component.whenStable();await component.componentInstance.loadContent();
    const wizard=component.componentInstance;
    expect(wizard.error()).toBe('');
    expect(wizard.proposal()!.resourceColumns.map(column=>column.id)).toContain(column.id);
    expect(wizard.state.resourceImports![column.id]).toMatchObject({name:'Editor name',recovery:'SHORT_REST'});
    Object.assign(wizard.state.resourceImports![column.id],{name:'Wizard name',recovery:'SHORT_REST_ONE'});
    wizard.state.classes[0].level=5;wizard.rebuild();wizard.rebuild();
    expect(wizard.proposal()!.sheet.resources![0]).toMatchObject({name:'Wizard name',recovery:'SHORT_REST_ONE',total:{kind:'fixed',value:5},used:2});
    expect(sheet.resources![0]).toMatchObject({name:'Editor name',recovery:'SHORT_REST',total:{kind:'fixed',value:99}});
    component.destroy();
  });

  it('keeps disabled-section choices out of the open decisions and restores saved answers when enabled again', () => {
    const f = fixture();
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    const choice = first.unresolved.find(choice => choice.scope === 'proficiencies')!;
    expect(choice.ownerKey).toBe(f.find('class', 'Mage').key);
    f.state.answers[choice.id] = ['arcana'];
    f.state.options['proficiencies'] = false;
    const disabled = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(disabled.choices.some(choice => choice.scope === 'proficiencies')).toBe(false);
    expect(disabled.sheet.character!.proficiencies?.skills?.['ARCANA']).toBeUndefined();
    f.state.options['proficiencies'] = true;
    const restored = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(restored.choices.some(entry => entry.id === choice.id)).toBe(true);
    expect(restored.unresolved.some(entry => entry.id === choice.id)).toBe(false);
    expect(restored.sheet.character!.proficiencies!.skills!['ARCANA']).toBe('PROFICIENT');
    expect(restored.values.find(value => value.path.at(-1) === 'ARCANA')?.origin).toBe('Mage (TEST)');
  });

  it('reviews the actual displayed class total instead of claiming a standalone level edit was kept', () => {
    const f = fixture(); f.sheet.character!.level = 99;
    f.sheet.classes = [{ name: 'Custom Class', custom: true, level: 2 }];
    const proposal = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(proposal.sheet.character!.level).toBe(6);
    expect(proposal.changes.filter(change => change.path[0] === 'character' && change.path[1] === 'level'))
      .toEqual([{ path: ['character', 'level'], label: 'Character level', action: 'Update' }]);
    expect(f.sheet.character!.level).toBe(99);
  });

  it('shows retained HP separately from its calculation and links open choices without changing the draft', async () => {
    const f = fixture(); f.sheet.character!.maxHp = 50; f.sheet.creatorWizard = f.state;
    const before = structuredClone(f.sheet);
    const cache = new IndexedDbContentCache();
    await cache.stage({ ...f.revision, status: 'staging' }); await cache.put(f.revision.id, f.records); await cache.activate(f.revision);
    await cache.saveSource('development-local', f.revision.source);
    const component = TestBed.createComponent(ClassWizardComponent); component.componentRef.setInput('sheet', f.sheet);
    component.detectChanges(); await component.whenStable(); await component.componentInstance.loadContent();
    const wizard = component.componentInstance;
    wizard.leaveManual = true; wizard.goToStage(3); component.detectChanges();
    expect(wizard.reviewSummary().find(stat => stat.label === 'Maximum HP')).toMatchObject({ before: 50, after: 50 });
    expect(wizard.proposal()!.hpContributions.map(part => part.total)).toEqual([20, 8]);
    expect(component.nativeElement.querySelector('[aria-label="Wizard HP calculation"]').textContent).toContain('28');
    expect(component.nativeElement.querySelector('[aria-label="Manual follow-up"]').textContent).toContain('skill proficiencies');
    const choice = wizard.proposal()!.unresolved[0];
    const open = [...component.nativeElement.querySelectorAll('[aria-label="Manual follow-up"] button')]
      .find((button: unknown) => (button as HTMLButtonElement).textContent?.includes(choice.label)) as HTMLButtonElement;
    open.click(); await component.whenStable();
    expect(wizard.stage).toBe(2);
    expect(component.nativeElement.textContent).toContain('Required Choices');
    expect(component.nativeElement.textContent).toContain('Optional Configuration');
    expect(component.nativeElement.textContent).toContain('Advanced Settings');
    expect(document.activeElement?.getAttribute('data-choice-id')).toBe(choice.id);
    expect(f.sheet).toEqual(before);
    wizard.goToStage(3); component.detectChanges(); await component.whenStable();
    expect(wizard.stage).toBe(3);
    let applied = f.sheet; let requested = '';
    wizard.applied.subscribe(value => applied = value); wizard.editRequested.subscribe(value => requested = value);
    const manualLabel = 'Apply and open Proficiencies & More for ' + choice.label;
    const buttons = [...component.nativeElement.querySelectorAll('button[aria-label]')] as HTMLButtonElement[];
    expect(buttons.map(button => button.getAttribute('aria-label'))).toContain(manualLabel);
    const manual = buttons.find(button => button.getAttribute('aria-label') === manualLabel)!;
    manual.click(); await component.whenStable(); expect(requested).toBe('Proficiencies & More');
    const next = component.nativeElement.querySelector('[aria-label="Apply and open Items for Equipment"]') as HTMLButtonElement;
    next.click(); await component.whenStable();
    expect(requested).toBe('Items'); expect(applied.character!.maxHp).toBe(50);
    expect(applied.creatorWizard!.classes).toEqual(f.state.classes);
    expect(f.sheet).toEqual(before);
    component.destroy();
  });

  it('reads Arcana Domain’s structured rule for exactly two Wizard cantrips', () => {
    const f = fixture();
    // This additionalSpells shape is taken from class-cleric.json (Arcana Domain, SCAG).
    const records = mapContent({
      class: [{ name: 'Cleric', source: 'PHB', hd: { number: 1, faces: 8 },
        casterProgression: 'full', spellcastingAbility: 'wis', classFeatures: [] }],
      subclass: [{ name: 'Arcana Domain', shortName: 'Arcana', source: 'SCAG',
        className: 'Cleric', classSource: 'PHB', subclassFeatures: [],
        additionalSpells: [{ known: { '1': { '_': [{ choose: 'level=0|class=Wizard', count: 2 }] } } }] }],
      spell: [
        { name: 'Light', source: 'PHB', level: 0, classes: { fromClassList: [{ name: 'Wizard', source: 'PHB' }] } },
        { name: 'Mage Hand', source: 'PHB', level: 0, classes: { fromClassList: [{ name: 'Wizard', source: 'PHB' }] } },
        { name: 'Fire Bolt', source: 'PHB', level: 0, classes: { fromClassList: [{ name: 'Wizard', source: 'PHB' }] } },
        { name: 'Shield', source: 'PHB', level: 1, classes: { fromClassList: [{ name: 'Wizard', source: 'PHB' }] } },
        { name: 'Guidance', source: 'PHB', level: 0, classes: { fromClassList: [{ name: 'Cleric', source: 'PHB' }] } },
      ],
    }, 'arcana-domain.json').records;
    const index = new Map(records.map(record => [record.key, record]));
    f.state.classes = [{ selectionId: 'cleric', level: 1,
      classKey: records.find(record => record.kind === 'class')!.key,
      subclassKey: records.find(record => record.kind === 'subclass')!.key }];
    const first = previewClassWizard(f.sheet, f.state, f.revision, index);
    expect(first.errors).toEqual([]); expect(first.warnings).toEqual([]);
    const choice = first.choices.find(choice => choice.label === 'Arcana Domain: spells')!;
    expect(choice.count).toBe(2);
    expect(choice.candidates.map(candidate => index.get(candidate.value)!.name).sort()).toEqual(['Fire Bolt', 'Light', 'Mage Hand']);
    f.state.answers[choice.id] = [choice.candidates[0].value];
    expect(previewClassWizard(f.sheet, f.state, f.revision, index).unresolved).toHaveLength(1);
    f.state.answers[choice.id] = [choice.candidates[0].value, choice.candidates[0].value];
    expect(previewClassWizard(f.sheet, f.state, f.revision, index).unresolved).toHaveLength(1);
    f.state.answers[choice.id] = choice.candidates.slice(0, 2).map(candidate => candidate.value);
    const result = previewClassWizard(f.sheet, f.state, f.revision, index);
    expect(result.unresolved).toEqual([]);
    expect(result.sheet.spells!.filter(spell => spell.listType === 'KNOWN')).toHaveLength(2);
    expect(result.sheet.spells!.filter(spell => spell.listType === 'PREPARED')).toHaveLength(2);
    expect(result.sheet.spells!.every(spell => ['KNOWN', 'PREPARED'].includes(spell.listType!) && spell.castingSourceName === 'Arcana Domain (SCAG)')).toBe(true);
    expect(result.sheet.character!.featureSources!.find(source => source.name === 'Arcana Domain (SCAG)')!.usesWisdom).toBe(true);
  });

  it('offers background choices, recalculates HP and keeps unsaved bonuses out of the original sheet', async () => {
    const f = fixture();
    const [background] = mapContent({ background: [{ name: 'Scout', source: 'TEST', entries: [],
      ability: [{ choose: { weighted: { from: ['con', 'dex', 'str'], weights: [2, 1] } } }] }] }, 'scout.json').records;
    f.index.set(background.key, background);
    f.state.backgroundKey = background.key;
    const before = structuredClone(f.sheet);
    const component = TestBed.createComponent(ClassWizardComponent);
    component.componentRef.setInput('sheet', f.sheet);
    const wizard = component.componentInstance;
    wizard.loadContent = async () => {
      f.index.forEach((value, key) => wizard.records.set(key, value));
      wizard.state = f.state;
      wizard.revision.set(f.revision);
      wizard.loading.set(false);
      wizard.rebuild();
    };
    wizard.stage = 2;
    await component.whenStable();
    expect(wizard.pendingBonuses().map(row => row.label)).toEqual(['Scout']);
    expect(wizard.canReview).toBe(false);
    const selects = component.nativeElement.querySelectorAll('[aria-label="Ability allocation"] select');
    expect(selects.length).toBe(2);
    for (const [index, ability] of [[1, 'dex'], [0, 'con']] as const) {
      selects[index].value = ability;
      selects[index].dispatchEvent(new Event('change'));
      await component.whenStable();
    }
    expect(wizard.pendingBonuses()).toEqual([]);
    expect(wizard.effectiveScores().constitution).toBe(16);
    expect(wizard.proposal()!.sheet.character!.abilityScores).toMatchObject({ constitution: 16, dexterity: 11 });
    expect(wizard.proposal()!.sheet.character!.maxHp).toBe(32);
    expect(wizard.proposal()!.hpContributions.map(part => part.constitutionModifier)).toEqual([3, 3]);
    const saved = wizard.proposal()!.sheet;
    const reopened = previewClassWizard(saved, saved.creatorWizard!, f.revision, f.index);
    expect(reopened.sheet.character!.maxHp).toBe(32);
    expect(reopened.sheet.character!.abilityScores!.constitution).toBe(16);
    wizard.selectBackground('');
    expect(wizard.proposal()!.sheet.character!.maxHp).toBe(28);
    expect(wizard.proposal()!.sheet.abilityBonuses!.choices).toEqual({});
    wizard.selectBackground(background.key);
    expect(wizard.proposal()!.sheet.character!.maxHp).toBe(32);
    expect(f.sheet).toEqual(before);
  });

  it('uses new fixed bonuses for innate spell uses while preserving a manual HP maximum', () => {
    const f = fixture();
    f.sheet.character!.maxHp = 80;
    f.find('subclass', 'School').data['additionalSpells'] = [{ innate: { '3': { daily: { int: ['Shield|TEST'] } } } }];
    const [background] = mapContent({ background: [{ name: 'Scholar', source: 'TEST', entries: [],
      ability: [{ int: 4, con: 2 }] }] }, 'scholar.json').records;
    f.index.set(background.key, background);
    f.state.backgroundKey = background.key;
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(result.summary.maxHp).toBe(32);
    expect(result.sheet.character!.maxHp).toBe(80);
    expect(result.sheet.spells!.find(s => s.name === 'Shield' && s.uses?.length)?.uses![0].total).toEqual({ kind: 'fixed', value: 2 });
    setAbilityBonusesEnabled(f.sheet, false);
    const manual = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(manual.summary.maxHp).toBe(28);
    expect(manual.sheet.character!.abilityScores!.intelligence).toBe(10);
  });

  it('starts on base stats, preserves automatic bonuses and applies edited scores only on confirmation', () => {
    const f = fixture();
    f.sheet.features = [{ editorId: 'sturdy', name: 'Sturdy', featureType: 'FEAT', source: 'TEST',
      featEntity: { name: 'Sturdy', source: 'TEST', entries: [], ability: [{ con: 2 }] } }];
    applyAbilityBonuses(f.sheet);
    const before = structuredClone(f.sheet);
    const component = TestBed.createComponent(ClassWizardComponent);
    component.componentRef.setInput('sheet', f.sheet);
    const wizard = component.componentInstance;
    f.index.forEach((value, key) => wizard.records.set(key, value));
    wizard.state = f.state; wizard.revision.set(f.revision); wizard.leaveManual = true;
    expect(wizard.stage).toBe(0);
    expect(wizard.scores().constitution).toBe(14);
    wizard.setScore('constitution', null); wizard.advance();
    expect(wizard.stage).toBe(0);
    wizard.setScore('constitution', 15.5); wizard.goToStage(3);
    expect(wizard.stage).toBe(0);
    wizard.setScore('constitution', 16); wizard.advance();
    expect(wizard.stage).toBe(1);
    expect(wizard.proposal()!.hpContributions[0].constitutionModifier).toBe(4);
    expect(f.sheet).toEqual(before);
    wizard.goToStage(3);
    let result = f.sheet;
    wizard.applied.subscribe(sheet => result = sheet);
    wizard.apply();
    expect(result.abilityBonuses!.base.constitution).toBe(16);
    expect(result.character!.abilityScores!.constitution).toBe(18);
    expect(f.sheet).toEqual(before);
  });

  it('updates scores directly for manual sheets without enabling bonuses', () => {
    const f = fixture();
    setAbilityBonusesEnabled(f.sheet, false);
    const component = TestBed.createComponent(ClassWizardComponent);
    component.componentRef.setInput('sheet', f.sheet);
    const wizard = component.componentInstance;
    wizard.setScore('strength', 17);
    expect(wizard.scoreDraft().character.abilityScores.strength).toBe(17);
    expect(wizard.scoreDraft().abilityBonuses!.enabled).toBe(false);
    expect(f.sheet.character!.abilityScores!.strength).toBe(10);
  });

  it('shows extra HP only on request, restores saved bonuses and removes disabled ones from the preview', async () => {
    for (const saved of [undefined, 2]) {
      const f = fixture();
      f.sheet.creatorWizard = { ...f.state, extraHpPerLevel: saved };
      const component = TestBed.createComponent(ClassWizardComponent);
      component.componentRef.setInput('sheet', f.sheet);
      const wizard = component.componentInstance;
      wizard.loadContent = async () => {
        f.index.forEach((value, key) => wizard.records.set(key, value));
        wizard.revision.set(f.revision);
        wizard.loading.set(false);
        wizard.rebuild();
      };
      wizard.stage = 2;
      await component.whenStable();
      const toggle = component.nativeElement.querySelector('[name="wizard-enable-extra-hp"]');
      const amount = () => component.nativeElement.querySelector('[name="wizard-extra-hp"]');
      expect(toggle.closest('details').open).toBe(!!saved);
      expect(toggle.checked).toBe(!!saved);
      if (!saved) {
        expect(amount()).toBeNull();
        toggle.closest('details').open = true;
        toggle.click();
        await component.whenStable();
        amount().value = '2';
        amount().dispatchEvent(new Event('input'));
        await component.whenStable();
      }
      expect(amount().value).toBe('2');
      expect(wizard.proposal()!.summary.maxHp).toBe(36);
      toggle.click();
      await component.whenStable();
      expect(amount()).toBeNull();
      expect(wizard.proposal()!.summary.maxHp).toBe(28);
      expect(f.sheet.creatorWizard.extraHpPerLevel).toBe(saved);
      component.destroy();
    }
  });

  it('adds extra HP once per class level and remembers the amount on later level-ups', () => {
    const f = fixture();
    f.state.extraHpPerLevel = 2;
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(first.hpContributions.map(part => part.total)).toEqual([26, 10]);
    expect(first.sheet.character!.maxHp).toBe(36);
    const saved = structuredClone(first.sheet.creatorWizard!);
    expect(saved.extraHpPerLevel).toBe(2);
    saved.classes[0].level = 4;
    const next = previewClassWizard(first.sheet, saved, f.revision, f.index);
    expect(next.sheet.character!.maxHp).toBe(44);
    first.sheet.character!.maxHp = 70;
    expect(previewClassWizard(first.sheet, saved, f.revision, f.index).sheet.character!.maxHp).toBe(70);
    saved.extraHpPerLevel = -1;
    expect(previewClassWizard(first.sheet, saved, f.revision, f.index).hpErrors.length).toBeGreaterThan(0);
    saved.options['hp'] = false;
    expect(previewClassWizard(first.sheet, saved, f.revision, f.index).hpErrors).toEqual([]);
  });

  it('calculates HP per level, retains custom rolls, and preserves HP when disabled', () => {
    const f = fixture();
    f.state.hpMode = 'max-minus-two';
    f.state.classes[0].hpLevels = { 2: { mode: 'custom', value: 3 } };
    f.state.classes[1].hpLevels = { 1: { mode: 'max' } };
    const preview = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(preview.errors).toEqual([]);
    expect(preview.hpContributions.map(part => part.rolls)).toEqual([[6, 3, 4], [10]]);
    expect(preview.sheet.character?.maxHp).toBe(31);
    expect(preview.sheet.creatorWizard?.classes[0].hpLevels).toEqual({ 2: { mode: 'custom', value: 3 } });

    f.state.classes[0].hpLevels[2].value = 7;
    const invalid = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(invalid.hpErrors).toContain('Enter a custom HP roll between 1 and 6 for Mage level 2.');
    f.state.options['hp'] = false;
    f.sheet.character!.maxHp = 50;
    const kept = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(kept.hpErrors).toEqual([]);
    expect(kept.sheet.character?.maxHp).toBe(50);
  });

  it('prefills ordered multiclass HP, proficiencies, sources, features, known spells and daily casting', async () => {
    const f = fixture();
    const initial = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(initial.errors).toEqual([]); expect(initial.unresolved).toHaveLength(1);
    const skill = initial.choices.find(choice => choice.label.endsWith(': skill proficiencies'))!;
    f.state.answers[skill.id] = ['arcana'];
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(result.errors).toEqual([]); expect(result.warnings).toEqual([]); expect(result.unresolved).toEqual([]);
    expect(result.sheet.character!.level).toBe(4); expect(result.sheet.character!.maxHp).toBe(28);
    expect(result.sheet.character!.hitDice).toEqual([{ dieType: 'd6', total: 3, used: 0, userAdded: false }, { dieType: 'd10', total: 1, used: 0, userAdded: false }]);
    expect(result.sheet.character!.proficiencies!.savingThrows).toEqual(['INT', 'WIS']);
    expect(result.sheet.character!.proficiencies!.skills!['ARCANA']).toBe('PROFICIENT');
    expect(result.sheet.character!.proficiencies!.martialWeapons).toBe(true);
    expect(result.sheet.features).toHaveLength(4);
    expect(result.sheet.character!.spellSlots!['Mage (TEST)'].map(slot => slot.total)).toEqual([4, 2]);
    expect(result.sheet.spells!.some(spell => spell.name === 'Spark' && spell.listType === 'KNOWN')).toBe(true);
    expect(result.sheet.spells!.find(spell => spell.listType === 'PREPARED')!.uses![0].freeUsesRegainCondition).toBe('LONG_REST');
    expect(f.sheet.features).toBeUndefined(); validateBasicInfo(result.sheet);
    const repository = new IndexedDbCharacterRepository(); await repository.save(result.sheet, 0);
    const saved = (await repository.list()).find(entry => entry.id === result.sheet.character!.characterUuid)!.sheet;
    expect(saved.creatorWizard!.classes).toEqual(f.state.classes);
    expect(saved.features![0].contentReference!.commit).toBe(f.revision.commit);
  });

  it('refills deletions once and preserves manual HP, source settings, notes and used counters', () => {
    const f = fixture(); const first = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    const repeated = previewClassWizard(first, first.creatorWizard!, f.revision, f.index);
    expect(repeated.changes).toEqual([]); expect(repeated.sheet.features).toHaveLength(4);
    first.character!.maxHp = 123;
    first.character!.featureSources![0].customDc = 19;
    first.features![0].notes = [{ tag: 'Tactics', notes: ['Keep me'], isEditable: false }];
    const removedId = first.features![1].editorId; first.features!.splice(1, 1);
    (first.character!.hitDice as { used: number }[])[0].used = 2;
    first.character!.spellSlots!['Mage (TEST)'][0].used = 2;
    const nextState = structuredClone(first.creatorWizard!); nextState.classes[0].level = 4;
    const next = previewClassWizard(first, nextState, f.revision, f.index).sheet;
    expect(next.character!.maxHp).toBe(123); expect(next.character!.level).toBe(5);
    expect(next.character!.featureSources![0].customDc).toBe(19);
    expect(next.features!.filter(feature => feature.editorId === removedId)).toHaveLength(1);
    expect(next.features![0].notes![0]).toEqual({ tag: 'Tactics', notes: ['Keep me'], isEditable: false });
    expect((next.character!.hitDice as { total: number; used: number }[])[0]).toMatchObject({ total: 4, used: 2 });
    expect(next.character!.spellSlots!['Mage (TEST)'][0].used).toBe(2);
  });

  it('removes a whole class with its annotated features, pools and casting dependencies only in the draft', () => {
    const f = fixture();
    f.find('class','Mage').data['classTableGroups'] = [{ colLabels: ['Points'], rows: Array.from({length:20}, () => [4]) }];
    f.find('classFeature','Gift').data['consumes'] = { name: 'Point' };
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    first.features!.find(x => x.name === 'Gift')!.notes = [{ tag: 'Notes', notes: ['Old'] }];
    first.resources![0].used = 2;
    const state = structuredClone(first.creatorWizard!);
    state.classes.shift();
    const result = previewClassWizard(first, state, f.revision, f.index);
    expect(result.sheet.features!.map(x => x.name)).toEqual(['Training']);
    expect(result.sheet.character!.featureSources!.map(x => x.name)).toEqual(['Fighter (TEST)']);
    expect(result.sheet.resources).toEqual([]);
    expect(result.sheet.spells ?? []).toEqual([]);
    expect(result.sheet.character!.spellSlots?.['Mage (TEST)']).toBeUndefined();
    expect(result.changes.some(c => c.label === 'Gift' && c.action === 'Remove')).toBe(true);
    expect(first.resources![0].used).toBe(2);
    expect(first.features!.length).toBe(4);
  });

  it('retires a subclass feature with an automatic resource link and its unused pool', () => {
    const f = fixture();
    f.find('subclass','School').data['subclassTableGroups'] = [{colLabels:['Points'],rows:[[1],[2],[3]]}];
    f.find('subclassFeature','School Gift').data['consumes'] = {name:'Points'};
    const first = previewClassWizard(f.sheet,f.state,f.revision,f.index).sheet;
    const gift = first.features!.find(feature => feature.name === 'School Gift')!;
    expect(gift.resourceLinks).toHaveLength(1);
    const state = structuredClone(first.creatorWizard!);
    state.classes[0].subclassKey = undefined;
    const next = previewClassWizard(first,state,f.revision,f.index).sheet;
    expect(next.features!.some(feature => feature.editorId === gift.editorId)).toBe(false);
    expect(next.resources?.some(pool => pool.id === gift.resourceLinks![0].resourceId)).toBe(false);
    gift.resourceLinks![0].amount = 2;
    const edited = previewClassWizard(first,state,f.revision,f.index).sheet;
    expect(edited.features!.some(feature => feature.editorId === gift.editorId)).toBe(false);
  });

  it('removes obsolete automatic entries including annotated features and their source', () => {
    const f = fixture(); const first = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    const subclassFeature = first.features!.find(feature => feature.name === 'School Gift')!;
    subclassFeature.notes = [{ tag: 'Keep', notes: ['My note'] }];
    const state = structuredClone(first.creatorWizard!); state.classes[0].subclassKey = undefined; state.classes[0].level = 1;
    const next = previewClassWizard(first, state, f.revision, f.index).sheet;
    expect(next.features!.some(feature => feature.name === 'Greater Gift')).toBe(false);
    expect(next.features!.some(feature => feature.name === 'School Gift')).toBe(false);
    expect(next.creatorWizard!.baseline.some(entry => entry.path[1] === subclassFeature.editorId)).toBe(false);
    expect(next.character!.featureSources!.some(source => source.name === subclassFeature.featureSourceName)).toBe(false);
  });

  it('does not make noncasting subclasses into spellcasting sources', () => {
    const f = fixture();
    const subclass = f.find('subclass', 'School');
    subclass.data = { ...subclass.data, className: 'Fighter', additionalSpells: [] };
    f.state.classes = [{ selectionId: 'fighter', classKey: f.find('class', 'Fighter').key, subclassKey: subclass.key, level: 3 }];
    // Re-key to match the Fighter subclass reference used by validation.
    f.index.delete(subclass.key);
    subclass.key = JSON.stringify(['subclass', 'School', 'TEST', 'Fighter', 'TEST']);
    f.index.set(subclass.key, subclass); f.state.classes[0].subclassKey = subclass.key;
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(result.character!.featureSources!.every(source => !source.isSpellcastingSource)).toBe(true);
  });

  it('recognizes explicit casting abilities but ignores empty spell definitions', () => {
    const f = fixture(); const fighter = f.find('class', 'Fighter');
    fighter.data['spellcastingAbility'] = 'int';
    fighter.data['additionalSpells'] = [{ ability: 'int' }];
    f.state.classes = [{ selectionId: 'fighter', classKey: fighter.key, level: 3 }];
    f.state.speciesKey = 'species-test';
    f.index.get('species-test')!.data['additionalSpells'] = [];
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(result.character!.featureSources!.map(source => [source.name, source.isSpellcastingSource]))
      .toEqual([['Fighter (TEST)', true]]);
    f.index.get('species-test')!.data['spellcastingAbility'] = 'wis';
    const speciesCasting = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(speciesCasting.character!.featureSources!.find(source => source.name === 'Elf (TEST)'))
      .toMatchObject({ isGeneralFeatureSource: false, isSpellcastingSource: true, usesWisdom: true });
    expect(result.species!.name).toBe('Elf');
  });

  it('handles species prefill and keeps existing manual fields without imposing class limits on ordinary editing', () => {
    const f = fixture(); f.state.speciesKey = 'species-test';
    f.sheet.character!.level = 25; f.sheet.character!.maxHp = 55;
    f.sheet.character!.proficiencies = { languages: ['Common'], skills: { ARCANA: 'EXPERTISE' } };
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(result.character!.level).toBe(4); expect(result.character!.maxHp).toBe(55);
    expect(walkingSpeedFeet(result.character!.speeds)).toBe(25); expect(result.character!.senses!['Darkvision']).toBe(60);
    expect(result.character!.proficiencies!.languages).toEqual(['Common', 'Elvish']);
    expect(result.character!.proficiencies!.skills!['ARCANA']).toBe('EXPERTISE');
    expect(result.species!.name).toBe('Elf'); validateBasicInfo(result);
    expect(result.character!.featureSources!.some(source => source.name === 'Elf (TEST)')).toBe(false);
    primaryWalkingSpeed(result.character!.speeds)!.value = { kind: 'fixed', feet: 50 };
    expect(walkingSpeedFeet(previewClassWizard(result, result.creatorWizard!, f.revision, f.index).sheet.character!.speeds)).toBe(50);
  });

  it('fills structured movement from the Wizard while preserving play overrides on later previews', () => {
    const f = fixture(); f.state.speciesKey = 'species-test';
    f.index.get('species-test')!.data['speed'] = { walk: 30, fly: true, canHover: true,
      swim: { number: 20, condition: 'while transformed' }, alternate: { walk: [{ number: 40, condition: 'on all fours' }] } };
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(result.character!.speeds).toEqual(expect.arrayContaining([
      { id: 'fly', type: 'fly', value: { kind: 'walkingSpeed' }, canHover: true },
      expect.objectContaining({ type: 'swim', condition: 'while transformed' }),
      expect.objectContaining({ type: 'walk', condition: 'on all fours' }),
    ]));
    primaryWalkingSpeed(result.character!.speeds)!.overrideFeet = 50;
    const updated = previewClassWizard(result, result.creatorWizard!, f.revision, f.index).sheet;
    expect(walkingSpeedFeet(updated.character!.speeds)).toBe(50);
    expect(updated.creatorWizard!.protectedPaths).not.toContainEqual(['speeds', 'walk']);
    validateBasicInfo(updated);
  });

  it('offers species resistance choices and replaces generated selections while keeping manual resistances', () => {
    const f = fixture(); f.state.speciesKey = 'species-test';
    f.index.get('species-test')!.data['resist'] = [{ choose: { from: ['acid', 'lightning', 'fire', 'poison', 'cold'] } }];
    f.sheet.character!.resistances = ['Thunder'];
    const initial = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    const choice = initial.choices.find(choice => choice.label === 'Elf: resistance')!;
    expect(choice.count).toBe(1); expect(choice.searchable).toBe(false);
    expect(choice.candidates.map(candidate => candidate.label)).toEqual(['Acid', 'Lightning', 'Fire', 'Poison', 'Cold']);
    expect(initial.unresolved).toContain(choice);
    expect(initial.sheet.character!.resistances).toEqual(['Thunder']);
    f.state.answers[choice.id] = ['fire'];
    const selected = previewClassWizard(f.sheet, f.state, f.revision, f.index);
    expect(selected.sheet.character!.resistances).toEqual(['Thunder', 'Fire']);
    expect(selected.sheet.species!.notes![0]).toMatchObject({ tag: 'Choices', notes: ['Resistance: Fire'], isEditable: false });
    const nextState = structuredClone(selected.sheet.creatorWizard!);
    nextState.answers[choice.id] = ['cold'];
    const changed = previewClassWizard(selected.sheet, nextState, f.revision, f.index);
    expect(changed.sheet.character!.resistances).toEqual(['Thunder', 'Cold']);
    expect(changed.sheet.species!.notes).toHaveLength(1);
    expect(changed.sheet.species!.notes![0].notes).toEqual(['Resistance: Cold']);
    nextState.answers[choice.id] = ['invalid'];
    expect(previewClassWizard(f.sheet, nextState, f.revision, f.index).unresolved.some(entry => entry.id === choice.id)).toBe(true);
  });

  it('fills the chosen species casting ability into its source and preserves species annotations', () => {
    const f = fixture(); const species = f.index.get('species-test')!;
    species.data['additionalSpells'] = [{ ability: { choose: ['int', 'wis', 'cha'] }, innate: { '1': ['Spark|TEST'] } }];
    f.state.speciesKey = species.key;
    f.state.answers[`ability:wizard-species:${species.key}`] = ['wis'];
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(first.character!.featureSources!.find(source => source.name === 'Elf (TEST)')).toMatchObject({ isGeneralFeatureSource: false, isSpellcastingSource: true, usesWisdom: true });
    first.species!.notes = [{ tag: 'Traits', notes: ['Keep the trait note'], isEditable: false }];
    first.species!.uses = [{ tag: 'Trait', total: { kind: 'fixed', value: 2 }, used: 1, freeUsesRegainCondition: 'SHORT_REST_ONE' }];
    const next = previewClassWizard(first, first.creatorWizard!, f.revision, f.index).sheet;
    expect(next.species!.notes).toContainEqual(first.species!.notes[0]);
    expect(next.species!.notes!.find(group => group.tag === 'Choices')!.notes).toEqual(['Casting ability: Wisdom']);
    expect(next.species!.uses).toEqual(first.species!.uses);
    const state = structuredClone(next.creatorWizard!); state.speciesKey = undefined;
    const removed = previewClassWizard(next, state, f.revision, f.index).sheet;
    expect(removed.species).toBeUndefined();
    expect(walkingSpeedFeet(removed.character!.speeds)).toBe(30); validateBasicInfo(removed);
  });

  it('rejects mismatched subclasses and calculates pact and pooled multiclass slots', () => {
    const f = fixture(); const subclass = f.find('subclass', 'School');
    expect(matchesSubclass(subclass, f.find('class', 'Fighter').key)).toBe(false);
    f.state.classes[1].subclassKey = subclass.key;
    expect(previewClassWizard(f.sheet, f.state, f.revision, f.index).errors.length).toBeGreaterThan(0);
    f.state.classes[1] = { selectionId: 'pact', classKey: f.find('class', 'Pact').key, level: 3 };
    const pact = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(pact.character!.spellSlots!['Pact (TEST)'][0]).toMatchObject({ level: 2, total: 2, regainCondition: 'SHORT_REST' });
    const secondMage = { ...f.find('class', 'Mage'), key: 'second-mage', name: 'Second Mage',
      data: { ...f.find('class', 'Mage').data, name: 'Second Mage', classFeatures: [] } };
    f.index.set(secondMage.key, secondMage);
    f.state.classes[1] = { selectionId: 'second', classKey: secondMage.key, level: 1 };
    const combined = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(combined.character!.spellSlots!['Shared Spellcasting'].map(slot => slot.total)).toEqual([4, 3]);
  });

  it('shows the actual list destination separately for each class, including renamed sources', () => {
    const f = fixture();
    const sheet = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    sheet.character!.featureSources!.find(source => source.name === 'Mage (TEST)')!.name = 'My magic';
    const preview = previewClassWizard(sheet, sheet.creatorWizard!, f.revision, f.index);
    expect(preview.castingDetails.get('mage')).toMatchObject({ source: 'My magic', progression: 'Full caster' });
    expect(preview.castingDetails.get('mage')!.extra).toBe(2);
    expect(preview.castingDetails.get('mage')!.automatic).toEqual([{ source: 'School (TEST)', count: 1 }]);
    expect(preview.castingDetails.get('fighter')).toMatchObject({ progression: '', extra: 0 });
  });

  it('removes empty slot source buckets when a spellcasting subclass is removed', () => {
    const f = fixture();
    const subclass = { ...f.find('subclass', 'School'), key: 'eldritch-knight-test', name: 'Eldritch Knight',
      data: { name: 'Eldritch Knight', shortName: 'EK', source: 'TEST', className: 'Fighter',
        classSource: 'TEST', casterProgression: '1/3', spellcastingAbility: 'int', subclassFeatures: [] } };
    f.index.set(subclass.key, subclass);
    f.state.classes = [{ selectionId: 'fighter', classKey: f.find('class', 'Fighter').key,
      subclassKey: subclass.key, level: 3 }];
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(Object.values(first.character!.spellSlots!).flat().length).toBeGreaterThan(0);
    const nextState = structuredClone(first.creatorWizard!);
    delete nextState.classes[0].subclassKey;
    const next = previewClassWizard(first, nextState, f.revision, f.index).sheet;
    expect(next.character!.spellSlots).toBeUndefined();
  });

  it('honors unchecked sections and retires spent pools when their class is removed', () => {
    const f = fixture(); f.state.options = { features: false, spells: false, proficiencies: false };
    const hpOnly = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    expect(hpOnly.character!.maxHp).toBe(28); expect(hpOnly.features).toBeUndefined();
    expect(hpOnly.character!.featureSources).toBeUndefined(); expect(hpOnly.spells).toBeUndefined();
    f.state.options = {};
    const first = previewClassWizard(f.sheet, f.state, f.revision, f.index).sheet;
    (first.character!.hitDice as { used: number }[])[0].used = 1;
    first.character!.spellSlots!['Mage (TEST)'][0].used = 1;
    const state = structuredClone(first.creatorWizard!); state.classes.shift();
    const next = previewClassWizard(first, state, f.revision, f.index).sheet;
    expect(next.character!.hitDice).toEqual([expect.objectContaining({ dieType: 'd10' })]);
    expect(next.character!.spellSlots?.['Mage (TEST)']).toBeUndefined();
    expect(next.character!.featureSources!.some(source => source.name === 'Mage (TEST)')).toBe(false);
  });

  it('prefills current identity on each opening while preserving class choices and custom rows', async () => {
    const f = fixture(); const cache = new IndexedDbContentCache();
    await cache.stage({ ...f.revision, status: 'staging' });
    await cache.put(f.revision.id, f.records); await cache.activate(f.revision);
    await cache.saveSource('development-local', f.revision.source);
    f.sheet.creatorWizard = structuredClone(f.state);
    f.sheet.classes = [
      { name: 'Mage', classKey: f.state.classes[0].classKey, level: 7 },
      { name: 'Storyteller', custom: true, level: 2 },
    ];
    f.sheet.species = { name: 'Elf', contentReference: { key: 'species-test', revisionId: f.revision.id, sourceIdentity: f.revision.sourceIdentity, commit: f.revision.commit } };
    f.sheet.background = { name: 'Custom history' };
    const original = structuredClone(f.sheet);
    const open = async () => {
      const component = TestBed.createComponent(ClassWizardComponent);
      component.componentRef.setInput('sheet', f.sheet); await component.whenStable();
      await component.componentInstance.loadContent();
      return component;
    };
    const first = await open(); const wizard = first.componentInstance;
    expect(wizard.state.classes).toEqual([{ ...f.state.classes[0], level: 7, subclassKey: undefined }]);
    expect(wizard.state.speciesKey).toBe('species-test');
    expect(wizard.state.customBackgroundName).toBe('Custom history');
    expect(wizard.state.backgroundKey).toBeUndefined();
    expect(f.sheet).toEqual(original);
    wizard.state.classes[0].level = 9;
    await wizard.loadContent(true);
    expect(wizard.state.classes[0].level).toBe(9);
    first.destroy();
    f.sheet.classes[0].level = 8;
    f.sheet.classes[0].subclassKey = f.find('subclass', 'School').key;
    delete f.sheet.species; delete f.sheet.background;
    const second = await open();
    expect(second.componentInstance.state.classes[0].level).toBe(8);
    expect(second.componentInstance.state.classes[0].subclassKey).toBe(f.find('subclass', 'School').key);
    expect(second.componentInstance.state.speciesKey).toBeUndefined();
    expect(second.componentInstance.state.customBackgroundName).toBeUndefined();
  });

  it('can switch to the current library and back to the saved library without applying', async () => {
    const f = fixture(); const cache = new IndexedDbContentCache();
    await cache.stage({ ...f.revision, status: 'staging' });
    await cache.put(f.revision.id, f.records); await cache.activate(f.revision);
    const current = { ...f.revision, id: crypto.randomUUID() };
    await cache.stage({ ...current, status: 'staging' });
    await cache.put(current.id, f.records); await cache.activate(current);
    await cache.saveSource('development-local', current.source);
    f.sheet.creatorWizard = { ...f.state, revisionId: f.revision.id };
    const component = TestBed.createComponent(ClassWizardComponent);
    component.componentRef.setInput('sheet', f.sheet); await component.whenStable();
    const wizard = component.componentInstance;
    await wizard.loadContent();
    expect(wizard.revision()?.id).toBe(f.revision.id);
    await wizard.loadContent(true);
    expect(wizard.revision()?.id).toBe(current.id);
    expect(wizard.differentRevision).toBe(true);
    expect(wizard.savedRevisionAvailable).toBe(true);
    await wizard.loadContent();
    expect(wizard.revision()?.id).toBe(f.revision.id);
    expect(wizard.differentRevision).toBe(false);
    expect(f.sheet.creatorWizard.revisionId).toBe(f.revision.id);
  });

  it('reads a class inside the filtered dropdown without selecting it or losing the wizard draft', async ({onTestFinished}) => {
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function() { this.open = true; };
      onTestFinished(() => { Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal'); });
    }
    const f = fixture();
    f.records.push({ key:'skill-arcana', kind:'skill', name:'Arcana', publication:'TEST', file:'skills.json', links:[],
      data:{name:'Arcana',source:'TEST',entries:['Arcana description']} });
    const cache = new IndexedDbContentCache();
    await cache.stage({...f.revision, status:'staging'});
    await cache.put(f.revision.id, f.records);
    await cache.activate(f.revision);
    await cache.saveSource('development-local', f.revision.source);
    const component = TestBed.createComponent(ClassWizardComponent);
    component.componentRef.setInput('sheet', f.sheet);
    await component.whenStable();
    const wizard = component.componentInstance;
    await wizard.loadContent();
    wizard.addClass();
    wizard.stage = 1;
    component.changeDetectorRef.markForCheck();
    await component.whenStable();
    const before = structuredClone(wizard.state);
    component.nativeElement.querySelector('button[aria-label="Class"]').click();
    await component.whenStable();
    const filter = document.querySelector<HTMLInputElement>('input[aria-label="Search Class"]')!;
    filter.value = 'Mage';
    filter.dispatchEvent(new Event('input'));
    await component.whenStable();
    const read = document.querySelector<HTMLButtonElement>('button[aria-label="Read Mage (TEST) in the Compendium"]')!;
    read.focus();
    read.click();
    await component.whenStable();
    expect(wizard.reading()?.record.key).toBe(f.find('class','Mage').key);
    expect(wizard.reading()?.revision.id).toBe(f.revision.id);
    const dialog = component.nativeElement.querySelector('app-wizard-compendium dialog');
    expect(dialog.querySelector('h2').textContent).toBe('Mage');
    const table = 'table[aria-label="Class feature progression"]';
    expect(dialog.querySelector(table).textContent).toContain('Greater Gift');
    expect(dialog.querySelector(table).textContent).not.toContain('School Gift');
    dialog.dispatchEvent(new Event('close'));
    await component.whenStable();
    expect(wizard.reading()).toBeNull();
    expect(filter.isConnected).toBe(true);
    expect(filter.value).toBe('Mage');
    expect(wizard.state).toEqual(before);
    expect(wizard.stage).toBe(1);
    document.querySelector<HTMLButtonElement>('[role="dialog"] button[data-value]:not(:disabled)')!.click();
    await component.whenStable();
    expect(wizard.state.classes[0].classKey).toBe(f.find('class','Mage').key);
    const schoolBook = 'button[aria-label="Read School (TEST) in the Compendium"]';
    component.nativeElement.querySelector('button[aria-label="Subclass"]').click();
    await component.whenStable();
    document.querySelector<HTMLButtonElement>(schoolBook)!.click();
    await component.whenStable();
    expect(wizard.reading()?.record.key).toBe(f.find('class','Mage').key);
    expect(wizard.state.classes[0].subclassKey).toBeFalsy();
    component.nativeElement.querySelector('app-wizard-compendium dialog').dispatchEvent(new Event('close'));
    await component.whenStable();
    document.querySelector<HTMLButtonElement>(schoolBook)!.parentElement!.querySelector<HTMLButtonElement>('button[data-value]')!.click();
    await component.whenStable();
    expect(wizard.state.classes[0].subclassKey).toBe(f.find('subclass','School').key);
    expect(component.nativeElement.querySelector(schoolBook)).toBeNull();
    component.nativeElement.querySelector('button[aria-label="Read Mage (TEST) in the Compendium"]').click();
    await component.whenStable();
    const combined = component.nativeElement.querySelector('app-wizard-compendium dialog');
    expect(combined.querySelector(table).textContent).toContain('Greater Gift');
    expect(combined.querySelector(table).textContent).toContain('School Gift');
    combined.dispatchEvent(new Event('close'));
    await component.whenStable();
    wizard.stage = 2;
    component.changeDetectorRef.markForCheck();
    await component.whenStable();
    const beforeChoice = structuredClone(wizard.state.answers);
    expect(wizard.bookRecord('arcana')?.key).toBe('skill-arcana');
    expect(wizard.proposal()?.choices.some(choice => choice.candidates.some(c => c.value === 'arcana'))).toBe(true);
    component.nativeElement.querySelector('button[aria-label="Read Arcana (TEST) in the Compendium"]').click();
    await component.whenStable();
    expect(wizard.reading()?.record.key).toBe('skill-arcana');
    expect(wizard.state.answers).toEqual(beforeChoice);
    component.destroy();
  });

  it('loads the pinned local library, restricts subclass choices, reviews and applies a detached draft', async () => {
    const f = fixture(); const cache = new IndexedDbContentCache();
    await cache.stage({ ...f.revision, status: 'staging' }); await cache.put(f.revision.id, f.records); await cache.activate(f.revision);
    await cache.saveSource('development-local', f.revision.source);
    const component = TestBed.createComponent(ClassWizardComponent); component.componentRef.setInput('sheet', f.sheet);
    await component.whenStable(); await component.componentInstance.loadContent();
    const wizard = component.componentInstance; wizard.addClass(); wizard.selectClass(wizard.state.classes[0], f.find('class', 'Mage').key);
    f.sheet.character!.maxHp = 50; wizard.rebuild();
    expect(wizard.proposal()!.sheet.character!.maxHp).toBe(50);
    wizard.stage = 2;
    component.changeDetectorRef.markForCheck(); await component.whenStable();
    const protectedEdits = () => component.nativeElement.querySelector('[aria-label="Protected edits"]')?.textContent ?? '';
    expect(protectedEdits()).toContain('Maximum HP · 50 (wizard suggests 8)');
    const override = component.nativeElement.querySelector('input[aria-label="Override manual edits for Maximum HP"]');
    expect(override).toBeNull();
    toggleWizardRelease(f.sheet, ['character', 'maxHp']);
    wizard.rebuild(); component.changeDetectorRef.markForCheck(); await component.whenStable();
    expect(protectedEdits()).not.toContain('Maximum HP');
    expect(wizard.proposal()!.sheet.character!.maxHp).toBe(8);
    expect(f.sheet.character!.maxHp).toBe(50);
    wizard.state.options['hp'] = false; wizard.rebuild();
    expect(wizard.proposal()!.sheet.character!.maxHp).toBe(50);
    wizard.state.options['hp'] = true; wizard.stage = 1;
    expect(wizard.subclasses(wizard.state.classes[0]).map(record => record.name)).toEqual(['School']);
    wizard.advance(); expect(wizard.stage).toBe(2);
    const choice = wizard.proposal()!.choices.find(choice => choice.label.endsWith(': skill proficiencies'))!;
    wizard.toggleChoice(choice, 'arcana'); expect(wizard.choiceComplete(choice)).toBe(true);
    wizard.advance(); expect(wizard.stage).toBe(3);
    let applied = f.sheet; wizard.applied.subscribe(value => applied = value); wizard.apply();
    expect(applied.character!.level).toBe(1); expect(applied.character!.maxHp).toBe(8);
    expect(f.sheet.character!.maxHp).toBe(50);
  });
});

describe('Wizard feat choices', () => {
  function setup() {
    const f = fixture();
    const records = mapContent({
      class: [{ name: 'Hero', source: 'XPHB', hd: { number: 1, faces: 10 },
        classFeatures: [3, 6].map(n => 'Ability Score Improvement|Hero|XPHB|' + n),
        featProgression: [{ name: 'Fighting Style', category: ['FS'], progression: { '1': 1 } },
          { name: 'Ability Score Improvement', category: ['G'], progression: [0, 0, 1, 1, 1, 1] }] }],
      classFeature: [3, 6].map(level => ({ name: 'Ability Score Improvement', source: 'XPHB', className: 'Hero', classSource: 'XPHB', level, entries: [] })),
      feat: [{ name: 'Ability Score Improvement', source: 'XPHB', category: 'G', repeatable: true, entries: [] },
        { name: 'Defense', source: 'XPHB', category: 'FS', entries: [] },
        { name: 'Alert', source: 'XPHB', category: 'O', entries: [] }],
    }, 'feat-wizard.json').records;
    records.forEach(record => f.index.set(record.key, record));
    f.state.classes.push({ selectionId: 'hero', classKey: records.find(r => r.kind === 'class')!.key, level: 6 });
    const run = (sheet = f.sheet) => previewClassWizard(sheet, f.state, f.revision, f.index);
    return { ...f, run, feat: (name: string) => records.find(r => r.kind === 'feat' && r.name === name)! };
  }
  it('retires the old owner before matching the same feat on a new class', () => {
    const f = setup();
    const hero = f.state.classes.pop()!;
    const fighter = f.find('class','Fighter');
    fighter.data['featProgression'] = [{name:'Fighting Style', category:['FS'], progression:{'1':1}}];
    f.state.classes = [hero];
    const pick = (sheet = f.sheet) => {
      const slot = f.run(sheet).choices.find(c => c.label.includes('Fighting Style'))!;
      f.state.answers[slot.id] = [f.feat('Defense').key];
      return slot.id;
    };
    pick();
    const first = f.run().sheet;
    const old = first.features!.find(feature => feature.name === 'Defense')!;
    old.notes = [{tag:'Old',notes:['Only for Hero']}];
    old.uses = [{tag:'Uses',total:{kind:'fixed',value:1},used:1}];
    f.state.classes = [{selectionId:hero.selectionId, classKey:fighter.key, level:1}];
    const choice = pick(first);
    const next = f.run(first);
    const entries = next.sheet.features!.filter(feature => feature.name === 'Defense');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({featureSourceName:'Fighter (TEST)', notes:[], uses:[]});
    expect(entries[0].editorId).not.toBe(old.editorId);
    expect(next.sheet.creatorWizard!.featChoices!.find(c => c.id === choice)?.featureId).toBe(entries[0].editorId);
    expect(next.changes.filter(c => c.label === 'Defense').map(c => c.action)).toEqual(['Remove','Fill']);
    expect(next.changes.find(c => c.label === 'Defense' && c.action === 'Remove')?.removedCustomData).toEqual(['notes','uses']);
    expect(next.notices.join()).not.toContain('Using existing Defense');
    expect(next.sheet.character!.featureSources!.map(s => s.name)).toEqual(['Fighter (TEST)']);
    expect(f.run(next.sheet).sheet.features!.filter(feature => feature.name === 'Defense')).toEqual(entries);
    expect(first.features).toContainEqual(old);
  });

  it('follows declared feats and typed optional features, blocks cycles and retires dependent choices on swap', () => {
    const f = setup();
    const parent = f.feat('Defense'), child = f.feat('Alert');
    parent.data['featProgression'] = [{ name: 'Gift', category: ['O'], progression: { '*': 1 } }];
    child.data['optionalfeatureProgression'] = [{ name: 'Training', featureType: ['T'], progression: [0, 1, 1] }];
    const option = mapContent({ optionalfeature: [{ name: 'Practice', source: 'TEST', featureType: ['T'], entries: [],
      resist: ['fire'], featProgression: [{ name: 'Again', category: ['FS'], progression: { '3': 1 } }] }] }, 'extra.json').records[0];
    f.index.set(option.key, option);
    const slot = f.run().choices.find(c => c.label.includes('Fighting Style'))!;
    f.state.answers[slot.id] = [parent.key];
    const gift = f.run().choices.find(c => c.label === 'Defense · Gift')!;
    expect(gift.candidates[0].value).toBe(child.key);
    f.state.answers[gift.id] = [child.key];
    const training = f.run().choices.find(c => c.label.includes('Training'))!;
    f.state.answers[training.id] = [option.key];
    const first = f.run();
    expect(first.choices.find(c => c.label.includes('Again'))!.candidates.map(c => c.value)).not.toContain(parent.key);
    expect(first.sheet.character!.resistances).toContain('Fire');
    const again = f.run(first.sheet).sheet;
    expect(again.features!.filter(r => r.name === 'Practice')).toHaveLength(1);
    f.state.answers[slot.id] = [f.feat('Ability Score Improvement').key];
    const swapped = f.run(again).sheet;
    expect(swapped.features!.some(r => ['Alert', 'Practice'].includes(r.name!))).toBe(false);
    expect(swapped.character!.resistances ?? []).not.toContain('Fire');
    expect(swapped.creatorWizard!.answers[gift.id]).toBeUndefined();
  });

  it('combines declared senses once, respects manual edits and asks for resistance choices', () => {
    const f = setup();
    f.state.speciesKey = 'species-test';
    const parent = f.feat('Defense');
    parent.data['resist'] = ['cold', { choose: { from: ['fire', 'acid'] } }];
    parent.data['senses'] = [{ blindsight: 10, darkvision: 30 }];
    parent.data['bonusSenses'] = [{ darkvision: 30, truesight: 30 }];
    f.state.answers[f.run().choices.find(c => c.label.includes('Fighting Style'))!.id] = [parent.key];
    const choice = f.run().choices.find(c => c.id.startsWith('feature-resist:'))!;
    f.state.answers[choice.id] = ['acid'];
    const first = f.run().sheet;
    expect(first.character!.resistances).toEqual(expect.arrayContaining(['Cold', 'Acid']));
    expect(first.character!.senses).toMatchObject({ Darkvision: 90, Blindsight: 10 });
    expect(first.character!.senses!['Truesight']).toBeUndefined();
    expect(f.run(first).sheet.character!.senses!['Darkvision']).toBe(90);
    first.character!.senses!['Darkvision'] = 120;
    f.state.answers[choice.id] = ['fire'];
    const next = f.run(first).sheet;
    expect(next.character!.senses!['Darkvision']).toBe(120);
    expect(next.character!.resistances).not.toContain('Acid');
    expect(next.character!.resistances).toContain('Fire');
  });

  it('automatically links matching counters across sources and preserves manual links', () => {
    const f = setup();
    const gift = f.find('classFeature', 'Gift');
    gift.data['consumes'] = { name: 'Focus Point', amount: 2 };
    f.find('class', 'Mage').data['classTableGroups'] = [{ colLabels: ['Focus Point'], rows: Array.from({ length: 20 }, () => [6]) }];
    f.state.options['resourceReminders'] = true;
    const column = f.run().resourceColumns.find(c => c.name === 'Focus Point')!;
    f.state.resourceImports = { [column.id]: { enabled: true } };
    const initial = f.run();
    const suggestion = initial.resourceSuggestions[0];
    expect(suggestion).toMatchObject({ feature: 'Gift', cost: '2 × Focus Point', selected: true, source: 'Mage (TEST)' });
    expect(initial.sheet.features!.find(x => x.name === 'Gift')!.resourceLinks).toEqual([{ resourceId: column.id, amount: 2 }]);
    const confirm = () => previewClassWizard(f.sheet, f.state, f.revision, f.index, [], [], undefined, undefined, new Map());
    const linked = confirm().sheet;
    const entry = linked.features!.find(x => x.name === 'Gift')!;
    expect(entry.resourceLinks).toEqual([{ resourceId: column.id, amount: 2 }]);
    expect(linked.resources![0].used).toBe(0);
    entry.resourceLinks![0].amount = 3;
    expect(f.run(linked).sheet.features!.find(x => x.name === 'Gift')!.resourceLinks![0].amount).toBe(3);
    expect(f.run(linked).resourceSuggestions).toEqual([]);
    f.sheet.resources = [{ ...linked.resources![0], id: 'foreign', sourceId: 'other' },
      { ...linked.resources![0], id: 'reminder', mode: 'note' }];
    expect(confirm().resourceSuggestions[0].selected).toBe(true);
    f.sheet.resources.push({ ...linked.resources![0], id: 'duplicate' });
    expect(confirm().resourceSuggestions[0].manual).toMatch(/Multiple/);
    expect(confirm().sheet.features!.find(x => x.name === 'Gift')!.resourceLinks).toEqual([
      { resourceId: 'foreign', amount: 2 }, { resourceId: 'duplicate', amount: 2 }, { resourceId: column.id, amount: 2 }
    ]);
    const limited = previewClassWizard(f.sheet, f.state, f.revision, f.index, [], [], undefined, undefined,
      new Map([[suggestion.id, ['duplicate']]]));
    expect(limited.sheet.features!.find(x => x.name === 'Gift')!.resourceLinks).toEqual([{ resourceId: 'duplicate', amount: 2 }]);
    gift.data['consumes'] = { name: 'Focus Point', amountMin: 1, amountMax: 3 };
    expect(confirm().resourceSuggestions[0]).toMatchObject({ cost: '1–3 × Focus Point', manual: 'Multiple matching counters' });
    f.sheet.resources.pop();
    f.sheet.resources[0].name = 'Other';
    const range = confirm().resourceSuggestions[0];
    expect(range.selected).toBe(true);
    const accepted = previewClassWizard(f.sheet, f.state, f.revision, f.index, [], [], undefined, undefined, new Map());
    expect(accepted.sheet.features!.find(x => x.name === 'Gift')!.resourceLinks)
      .toEqual([{ resourceId: column.id, amount: 1, amountMax: 3 }]);
    expect(accepted.sheet.resources!.find(pool => pool.id === column.id)!.used).toBe(0);
    gift.data['consumes'] = { name: 'Unmatched' };
    const missing = f.run().resourceSuggestions[0];
    expect(missing.options?.every(option => !option.selected)).toBe(true);
    const mapped = previewClassWizard(f.sheet, f.state, f.revision, f.index, [], [], undefined, undefined,
      new Map([[missing.id, [column.id, 'foreign']]]));
    expect(mapped.sheet.features!.find(x => x.name === 'Gift')!.resourceLinks).toHaveLength(2);
    gift.data['consumes'] = { name: 'Focus Point', amountMin: 3, amountMax: 1 };
    expect(confirm().resourceSuggestions[0].manual).toBeTruthy();
    gift.data['consumes'] = { name: 'Focus Point', amountMin: 2 };
    expect(confirm().resourceSuggestions[0].manual).toMatch(/No valid cost/);
    f.state.resourceImports[column.id].enabled = false;
    const pool = { ...linked.resources![0], name: 'Sorcery Points' };
    f.sheet.resources = [pool];
    gift.data['consumes'] = { name: 'Sorcery Point' };
    const single = f.run().resourceSuggestions[0];
    expect(single.cost).toBe('1 × Sorcery Point');
    expect(single.manual).toBeUndefined();
    const applied = previewClassWizard(f.sheet, f.state, f.revision, f.index, [], [], undefined, undefined, new Map());
    expect(applied.sheet.features!.find(x => x.name === 'Gift')!.resourceLinks).toEqual([{ resourceId: pool.id, amount: 1 }]);
    f.sheet.resources.push({ ...pool, name: 'Sorcery Point', id: 'singular' });
    expect(f.run().resourceSuggestions[0].manual).toMatch(/Multiple/);
    f.sheet.resources.shift();
    gift.data['consumes'] = { name: 'Sorcery Points', amount: 2 };
    expect(f.run().resourceSuggestions[0].manual).toBeUndefined();
    f.state.options['features'] = false;
    expect(confirm().resourceSuggestions).toEqual([]);
  });

  it('uses only structured grants on class, subclass and selected optional features at the active level', () => {
    const f = setup();
    f.find('classFeature', 'Gift').data['skillProficiencies'] = [{ survival: true }];
    f.find('subclassFeature', 'School Gift').data['savingThrowProficiencies'] = [{ dex: true }];
    f.find('classFeature', 'Training').data['entries'] = ['Gain proficiency in Stealth.'];
    f.find('class', 'Mage').data['optionalfeatureProgression'] = [{ name: 'Options', featureType: ['TEST'], progression: { '1': 1 } }];
    const option = mapContent({ optionalfeature: [{ name: 'Workshop', source: 'TEST', featureType: ['TEST'],
      entries: [], toolProficiencies: [{ 'herbalism kit': true }] }] }, 'options.json').records[0];
    f.index.set(option.key, option);
    const slot = f.run().choices.find(c => c.label === 'Mage: optional features')!;
    f.state.answers[slot.id] = [option.key];
    const saved = f.run().sheet;
    const grants = saved.character!.proficiencies!;
    expect(grants.skills).toEqual({ SURVIVAL: 'PROFICIENT' });
    expect(grants.savingThrows).toContain('DEX');
    expect(grants.tools).toHaveProperty('Herbalism kit');
    f.state.classes[0].level = 2;
    f.state.answers[slot.id] = [];
    const lower = f.run(saved).sheet.character!.proficiencies!;
    expect(lower.savingThrows).not.toContain('DEX');
    expect(lower.tools).not.toHaveProperty('Herbalism kit');
    expect(lower.skills?.['SURVIVAL']).toBe('PROFICIENT');
  });

  it('offers expertise after a mixed feat pick, then restores independent skills on replacement', () => {
    const f = setup(), feat = f.feat('Defense');
    feat.data['skillToolLanguageProficiencies'] = [{ choose: [{ from: ['anySkill', 'herbalism kit', 'elvish'], count: 3 }] }];
    feat.data['expertise'] = [{ anyProficientSkill: 1 }];
    f.sheet.character!.proficiencies = { skills: { HISTORY: 'PROFICIENT', STEALTH: 'EXPERTISE' } };
    const slot = f.run().choices.find(c => c.label.includes('Fighting Style'))!;
    f.state.answers[slot.id] = [feat.key];
    const first = f.run();
    const mixed = first.choices[first.choices.findIndex(c => c.id === slot.id) + 1];
    expect(mixed.label).toBe('Defense: proficiencies');
    expect(mixed.candidates.find(c => c.value === 'history')?.takenBy).toBe('Manual');
    f.state.answers[mixed.id] = ['arcana', 'elvish', 'herbalism kit'];
    const expertise = f.run().choices.find(c => c.label === 'Defense: expertise')!;
    expect(expertise.candidates.map(c => c.value).sort()).toEqual(['arcana', 'history']);
    f.state.answers[expertise.id] = ['history'];
    const saved = f.run().sheet;
    expect(saved.character!.proficiencies).toMatchObject({ skills: { HISTORY: 'EXPERTISE', ARCANA: 'PROFICIENT' },
      languages: ['Elvish'], tools: { 'Herbalism kit': true } });
    const reopened = f.run(JSON.parse(JSON.stringify(saved))).sheet;
    expect(reopened.character!.proficiencies!.skills!['HISTORY']).toBe('EXPERTISE');
    f.state.answers[slot.id] = [f.feat('Alert').key];
    const swapped = f.run(reopened).sheet;
    expect(swapped.character!.proficiencies!.skills).toEqual({ HISTORY: 'PROFICIENT', STEALTH: 'EXPERTISE' });
    expect(swapped.character!.proficiencies!.languages).not.toContain('Elvish');
    expect(swapped.creatorWizard!.answers[mixed.id]).toBeUndefined();
    expect(swapped.creatorWizard!.answers[expertise.id]).toBeUndefined();
  });

  it('keeps repeatable feat choices separate and retains a shared proficiency after one copy is replaced', () => {
    const f = setup(), feat = f.feat('Ability Score Improvement');
    feat.data['skillProficiencies'] = [{ any: 1 }];
    feat.data['savingThrowProficiencies'] = [{ cha: true }];
    const slots = f.run().choices.filter(c => c.label.includes('Ability Score Improvement'));
    for (const slot of slots) f.state.answers[slot.id] = [feat.key];
    const choices = f.run().choices.filter(c => c.ownerKey === feat.key);
    expect(choices).toHaveLength(2);
    f.state.answers[choices[0].id] = ['arcana'];
    f.state.answers[choices[1].id] = ['perception'];
    const applied = f.run().sheet;
    expect(applied.character!.proficiencies!.skills).toEqual({ ARCANA: 'PROFICIENT', PERCEPTION: 'PROFICIENT' });
    f.state.answers[slots[0].id] = [f.feat('Alert').key];
    f.state.options['features'] = false;
    expect(f.run(applied).sheet.character!.proficiencies!.skills).toEqual(applied.character!.proficiencies!.skills);
    f.state.options['features'] = true;
    const swapped = f.run(applied).sheet;
    expect(swapped.character!.proficiencies!.skills).toEqual({ PERCEPTION: 'PROFICIENT' });
    expect(swapped.character!.proficiencies!.savingThrows).toContain('CHA');
    f.state.options['proficiencies'] = false;
    expect(f.run().sheet.character!.proficiencies?.skills?.['PERCEPTION']).toBeUndefined();
  });

  it('discards the replaced feat and its settings only on apply, including after a saved round trip', () => {
    const f = setup(), a = f.feat('Defense'), b = f.feat('Alert');
    a.data['ability'] = b.data['ability'] = [{ con: 2 }];
    const slot = f.run().choices.find(choice => choice.label.includes('Fighting Style'))!;
    f.state.answers[slot.id] = [a.key];
    const initial = f.run().sheet;
    const first = initial.features!.find(feature => feature.name === a.name)!;
    first.notes = [{ tag: 'Mine', notes: ['Old note'] }];
    first.uses = [{ tag: 'Manual', total: { kind: 'fixed', value: 3 }, used: 1 }];
    first.hidden = true;
    const bonus = 'feature:' + first.editorId;
    initial.abilityBonuses!.choices[bonus] = { optionIndex: 0 };
    initial.abilityBonuses!.custom[bonus] = [{ fixed: { con: 2 }, maximum: 20, hidden: false }];
    initial.combatActions = [{ name: 'Reaction', linkedResourceType: 'FEAT', linkedResource: { editorId: first.editorId } }];
    const before = structuredClone(initial);
    const ability = 'ability:' + slot.id + ':' + a.key;
    f.state.answers[ability] = ['int'];
    f.state.answers[slot.id] = [b.key];
    const swapped = f.run(initial);
    expect(swapped.notices.join()).toContain('Applying removes Defense');
    expect(swapped.changes.some(change => change.action === 'Remove' && change.path[1] === first.editorId)).toBe(true);
    expect(swapped.sheet.features!.some(feature => feature.editorId === first.editorId)).toBe(false);
    expect(swapped.sheet.abilityBonuses!.choices[bonus]).toBeUndefined();
    expect(swapped.sheet.abilityBonuses!.custom[bonus]).toBeUndefined();
    expect(swapped.sheet.creatorWizard!.answers[ability]).toBeUndefined();
    expect(swapped.sheet.creatorWizard).not.toHaveProperty('pausedFeatBonuses');
    expect(swapped.sheet.combatActions).toEqual([{ name: 'Reaction', linkedResourceType: 'OTHER' }]);
    expect(swapped.sheet.character!.abilityScores!.constitution).toBe(16);
    expect(swapped.sheet.character!.maxHp).toBe(initial.character!.maxHp);
    expect(initial).toEqual(before);
    f.state.answers[slot.id] = [a.key];
    expect(f.run(initial).sheet.features!.find(feature => feature.editorId === first.editorId)).toEqual(first);
    const reopened = JSON.parse(JSON.stringify(swapped.sheet));
    const legacy = { ...reopened.creatorWizard, pausedFeatBonuses: [bonus] };
    legacy.answers[slot.id] = [a.key];
    const back = previewClassWizard(reopened, legacy, f.revision, f.index).sheet;
    expect(back.creatorWizard).not.toHaveProperty('pausedFeatBonuses');
    expect(back.features!.find(feature => feature.editorId === first.editorId)).toMatchObject({ notes: [], uses: [] });
    expect(back.abilityBonuses!.custom[bonus]).toBeUndefined();
    expect(back.abilityBonuses!.choices[bonus]).toBeUndefined();
    expect(back.character!.abilityScores!.constitution).toBe(16);
  });

  it('removes only the replaced copy of a repeatable feat and leaves manual links alone', () => {
    const f = setup();
    const slots = f.run().choices.filter(choice => choice.label.includes('Ability Score Improvement'));
    for (const slot of slots) f.state.answers[slot.id] = [f.feat('Ability Score Improvement').key];
    const initial = f.run().sheet;
    const [one, two] = initial.features!.filter(e => e.featEntity);
    one.notes = [{ tag: 'A', notes: ['A'] }]; two.notes = [{ tag: 'B', notes: ['B'] }];
    const manual = createFeatureEntry(f.feat('Alert'), f.revision, { editorId: 'mine' });
    manual.notes = [{ tag: 'Manual', notes: ['Independent'] }];
    initial.features!.push(manual);
    f.state.answers[slots[0].id] = ['existing:mine'];
    const linked = f.run(initial).sheet;
    expect(linked.features!.filter(e => e.featEntity)).toEqual([two, manual]);
    f.state.answers[slots[0].id] = [f.feat('Defense').key];
    expect(f.run(linked).sheet.features).toContainEqual(manual);
  });

  it('clears only a confirmed species feat replacement, not a pending choice or disabled section', () => {
    const f = setup(), species = f.find('species', 'Elf');
    species.data['feats'] = [{ any: 1 }];
    f.state.speciesKey = species.key;
    const slot = f.run().choices.find(c => c.id.startsWith('species-feats:'))!;
    f.state.answers[slot.id] = [f.feat('Alert').key];
    const initial = f.run().sheet;
    const old = initial.features!.find(e => e.featEntity)!;
    old.notes = [{ tag: 'Old', notes: ['note'] }];
    f.state.answers[slot.id] = [];
    expect(f.run(initial).sheet.features).toContainEqual(old);
    f.state.answers[slot.id] = [f.feat('Defense').key];
    f.state.options['features'] = false;
    expect(f.run(initial).sheet.features).toContainEqual(old);
    f.state.options['features'] = true;
    expect(f.run(initial).sheet.features!.filter(e => e.featEntity).map(e => e.name)).toEqual(['Defense']);
  });

  it('keeps separate allocations for two copies of a repeatable feat', () => {
    const f = setup();
    const feat = f.feat('Ability Score Improvement');
    feat.data['ability'] = [{ choose: { from: ['con', 'str'], amount: 2 } }];
    const slots = f.run().choices.filter(choice => choice.label.includes('Ability Score Improvement'));
    for (const slot of slots) f.state.answers[slot.id] = [feat.key];
    const draft = f.run().sheet;
    const ids = draft.features!.filter(e => e.featEntity).map(e => 'feature:' + e.editorId);
    expect(ids.length).toBe(2);
    const edits = new Map<string, import('./wizard-ability-bonuses').WizardBonusEdit>([
      [ids[0], { choice: { chosen: ['con'] } }], [ids[1], { choice: { chosen: ['str'] } }],
    ]);
    const result = previewClassWizard(f.sheet, f.state, f.revision, f.index, [], [], undefined, edits);
    expect(result.sheet.character!.abilityScores).toMatchObject({ constitution: 16, strength: 12 });
    expect(result.summary.maxHp).toBe(draft.character!.maxHp! + 10);
    expect(f.run(result.sheet).sheet.character!.abilityScores).toEqual(result.sheet.character!.abilityScores);
    expect(f.sheet.abilityBonuses!.choices).toEqual({});
  });

  it('prioritizes Epic Boons at level 19 without excluding other feat categories', () => {
    const f = setup();
    const hero = f.index.get(f.state.classes[2].classKey)!;
    hero.data['featProgression'] = [{ name: 'Epic Boon', category: ['EB'], progression: { '19': 1 } }];
    const [boon] = mapContent({ feat: [{ name: 'Zeal', source: 'XPHB', category: 'EB', entries: [] }] }, 'boon.json').records;
    f.index.set(boon.key, boon);
    f.state.classes = [{ ...f.state.classes[2], level: 19 }];
    const options = f.run().choices.find(c => c.label.includes('Epic Boon'))!.candidates.map(c => c.value);
    expect(options[0]).toBe(boon.key);
    expect(options).toContain(f.feat('Ability Score Improvement').key);
    expect(options).toContain(f.feat('Alert').key);
  });

  it('combines explicit and actual class grants once per class level and keeps repeated ASIs independent', () => {
    const f = setup();
    const slots = f.run().choices.filter(c => c.featHint);
    expect(slots.map(c => c.label)).toEqual(['Hero (XPHB) · Level 1 · Fighting Style',
      'Hero (XPHB) · Level 3 · Ability Score Improvement', 'Hero (XPHB) · Level 6 · Ability Score Improvement']);
    expect(slots[0].candidates.map(c => c.value)).toEqual([f.feat('Defense').key, f.feat('Ability Score Improvement').key, f.feat('Alert').key, 'manual']);
    expect(slots[1].candidates[0].value).toBe(f.feat('Ability Score Improvement').key);
    for (const [i, slot] of slots.entries()) f.state.answers[slot.id] = [f.feat(i ? 'Ability Score Improvement' : 'Defense').key];
    const sheet = f.run().sheet;
    validateBasicInfo(sheet);
    const ids = sheet.features!.filter(e => e.featEntity).map(e => e.editorId);
    expect(new Set(ids).size).toBe(3);
    expect(f.run(sheet).sheet.features!.filter(e => e.featEntity).map(e => e.editorId)).toEqual(ids);
    const asi = f.feat('Ability Score Improvement');
    f.index.delete(asi.key);
    expect(f.run(sheet).sheet.features!.filter(e => e.featEntity).map(e => e.editorId)).toEqual(ids);
    f.index.set(asi.key, asi);
    f.state.classes[2].level = 5;
    expect(f.run(sheet).sheet.features!.filter(e => e.featEntity)).toHaveLength(2);
  });
  it('suggests Origin and Dragonmark first and accepts other categories on custom backgrounds', () => {
    const f = setup();
    f.state.customBackgroundName = 'Explorer';
    const extra = mapContent({ feat: [{ name: 'Mark', source: 'EFA', category: 'D', entries: [] },
      { name: 'Gift', source: 'TEST', category: 'DG', entries: [] }] }, 'marks.json').records;
    extra.forEach(r => f.index.set(r.key, r));
    const mark = extra.find(r => r.name === 'Mark')!;
    const options = () => f.run().choices.find(c => c.id === 'custom-background-origin')!.candidates;
    expect(options().filter(c => c.suggested).map(c => c.value)).toEqual([f.feat('Alert').key, mark.key]);
    const gift = extra.find(r => r.name === 'Gift')!;
    expect(options().find(c => c.value === gift.key)?.badge).toBe('DG');
    f.state.answers['custom-background-origin'] = [gift.key];
    expect(f.run().sheet.features!.some(e => e.contentReference?.key === gift.key)).toBe(true);
    f.sheet.features = [createFeatureEntry(mark, f.revision, { editorId: 'old' })];
    expect(options()[0]).toEqual({ value: 'existing:old', label: 'Link Existing · Mark (EFA)', badge: 'D', suggested: true });
    f.state.answers['custom-background-origin'] = ['existing:old'];
    expect(f.run().sheet.features!.filter(e => e.featEntity)).toEqual(f.sheet.features);
  });

  it('permits a non-suggested feat and an existing link outside the class category', () => {
    const f = setup();
    const slot = f.run().choices.find(c => c.label.includes('Fighting Style'))!;
    f.state.answers[slot.id] = [f.feat('Alert').key];
    expect(f.run().sheet.features!.some(e => e.featEntity?.name === 'Alert')).toBe(true);
    f.sheet.features = [createFeatureEntry(f.feat('Alert'), f.revision, { editorId: 'old' })];
    f.state.answers[slot.id] = ['existing:old'];
    const result = f.run();
    expect(result.choices.find(c => c.id === slot.id)!.candidates[0].value).toBe(f.feat('Defense').key);
    expect(result.sheet.creatorWizard!.featChoices!.find(c => c.id === slot.id)?.featureId).toBe('old');
    expect(result.sheet.features!.filter(e => e.featEntity)).toHaveLength(1);
  });

  it('reserves the species feat and keeps the background choice separate', () => {
    const f = setup();
    const species = f.find('species', 'Elf');
    species.data['feats'] = [{ anyFromCategory: { category: ['O'], count: 1 } }];
    f.state.speciesKey = species.key;
    f.state.customBackgroundName = 'Explorer';
    const slot = f.run().choices.find(c => c.id.startsWith('species-feats:'))!;
    f.state.answers[slot.id] = [f.feat('Alert').key];
    const result = f.run();
    expect(result.sheet.features!.find(e => e.featEntity)?.featureSourceName).toBe('Elf (TEST)');
    const available = result.unresolved.find(c => c.id === 'custom-background-origin')!.candidates.map(c => c.value);
    expect(available).not.toContain(f.feat('Alert').key);
    expect(available).toContain(f.feat('Defense').key);
  });
  it('tracks a deferred Origin pick, reuses a manual feat and detects its removal', () => {
    const f = setup(); f.state.classes = []; f.state.customBackgroundName = 'Explorer';
    const pending = f.run();
    const slot = pending.unresolved.find(c => c.featHint)!;
    expect(slot.candidates.map(c => c.value)).toEqual([f.feat('Alert').key, f.feat('Ability Score Improvement').key, f.feat('Defense').key, 'manual']);
    const review = (sheet: typeof f.sheet) => creatorReview(sheet)[0].items.find(i => i.id === 'feats');
    expect(review(pending.sheet)?.detail).toContain('Explorer');
    f.state.answers[slot.id] = [f.feat('Alert').key];
    expect(f.run().sheet.features![0].featureSourceName).toBe('Explorer');
    f.sheet.features = [createFeatureEntry(f.feat('Alert'), f.revision, { editorId: 'already' })];
    f.state.answers[slot.id] = ['existing:already'];
    const sheet = f.run().sheet;
    expect(sheet.features).toEqual(f.sheet.features);
    expect(review(sheet)).toBeUndefined();
    sheet.features = [];
    expect(review(sheet)?.wizard).toBe(true);
    f.state.options['features'] = false;
    expect(f.run().choices.some(c => c.featHint)).toBe(false);
  });
});

describe('Foundry supplements', () => {
  it('links a paid restore by internal name and keeps one free use through repeated previews', () => {
    const f = fixture();
    f.find('class','Mage').data['classTableGroups'] = [{colLabels:['Psionic Energy Die Number'],rows:[[2],[2],[4]]}];
    f.find('classFeature','Gift').data['resources'] = [{name:'Psionic Energy Die',type:'pointPool',count:4}];
    const feature = f.find('classFeature','Greater Gift');
    feature.data['consumes'] = {name:'Psionic Energy Die'};
    feature.foundry = {activities:[{consumption:{targets:[{type:'itemUses',value:'1'}]}},
      {consumption:{targets:[{type:'itemUses',value:'1',target:{consumes:{name:'Psionic Energy Die'}}},
        {type:'itemUses',value:'-1'}]}}]};
    const run = (sheet=f.sheet) => previewClassWizard(sheet,f.state,f.revision,f.index).sheet;
    const first = run();
    expect(first.resources).toHaveLength(1);
    const pool = first.resources![0];
    const gift = first.features!.find(x=>x.name==='Greater Gift')!;
    expect(gift.resourceLinks).toEqual([{resourceId:pool.id,amount:1}]);
    expect(gift.uses).toMatchObject([{total:{kind:'fixed',value:1},freeUsesRegainCondition:'LONG_REST'}]);
    pool.name='Custom';
    gift.resourceLinks=[];
    gift.uses![0].used=1;
    const next = run(first).features!.find(x=>x.name==='Greater Gift')!;
    expect(next.resourceLinks).toEqual([{resourceId:pool.id,amount:1}]);
    expect(next.uses).toMatchObject([{used:1}]);
  });

  it('shares one Second Wind pool between the owning activity and Tactical Mind', () => {
    const f = fixture();
    const fighter = f.find('class','Fighter');
    fighter.data['classFeatures'] = ['Second Wind|Fighter|TEST|1','Tactical Mind|Fighter|TEST|2'];
    for (const [i,name] of ['Second Wind','Tactical Mind'].entries()) {
      const row = mapContent({classFeature:[{name,source:'TEST',className:'Fighter',classSource:'TEST',level:i+1}]},'test.json').records[0];
      row.foundry = {name,system:i ? {} : {'uses.max':2},activities:[{consumption:{targets:[
        {type:'itemUses',value:'1',...(i ? {target:{prop:'classFeature',uid:'Second Wind|Fighter|TEST|1'}} : {})}
      ]}}]};
      f.index.set(row.key,row);
    }
    const run = (sheet=f.sheet) => previewClassWizard(sheet,f.state,f.revision,f.index);
    const levelOne = run();
    expect(levelOne.resourceSuggestions).toHaveLength(0);
    levelOne.sheet.features!.find(x=>x.name==='Second Wind')!.uses![0].used=1;
    f.state.classes[1].level=2;
    const first = run(levelOne.sheet).sheet;
    expect(first.resources?.[0].used).toBe(1);
    expect(first.resources).toHaveLength(1);
    const pool = first.resources![0];
    for (const name of ['Second Wind','Tactical Mind']) {
      const feature = first.features!.find(x=>x.name===name)!;
      expect(feature.resourceLinks).toEqual([{resourceId:pool.id,amount:1}]);
      expect(feature.uses).toEqual([]);
    }
    pool.used=1;
    first.features!.find(x=>x.name==='Second Wind')!.resourceLinks=[];
    const next = run(first).sheet;
    expect(next.resources).toMatchObject([{id:pool.id,used:1}]);
    expect(next.features!.find(x=>x.name==='Second Wind')!.resourceLinks).toEqual([{resourceId:pool.id,amount:1}]);
  });

  it('updates untouched level-based limits, retains manual trackers and reuses table resources', () => {
    const f = fixture();
    f.find('class','Mage').data['classTableGroups'] = [{colLabels:['Gift'],rows:Array.from({length:20},()=>[2])}];
    const system = {'uses.max':2,'uses.recovery':[{period:'lr',type:'recoverAll'},{period:'sr',type:'formula',formula:'1'}]};
    f.find('classFeature','Gift').foundry = {name:'Gift',system};
    f.find('classFeature','Greater Gift').foundry = {name:'Greater Gift',system:{...system,'uses.max':'@classes.mage.levels'}};
    const run = (sheet=f.sheet) => previewClassWizard(sheet,f.state,f.revision,f.index).sheet;
    const tracker = (sheet:typeof f.sheet) => sheet.features!.find(x=>x.name==='Greater Gift')!.uses![0];
    const first = run();
    expect(first.resources).toMatchObject([{name:'Gift',recovery:'SHORT_REST_ONE'}]);
    expect(first.features!.find(x=>x.name==='Gift')!.uses).toEqual([]);
    tracker(first).used = 2;
    f.state.classes[0].level = 5;
    const second = run(first);
    expect(tracker(second)).toMatchObject({used:2,total:{value:5}});
    tracker(second).total = {kind:'fixed',value:8};
    f.state.classes[0].level = 6;
    expect(tracker(run(second))).toMatchObject({used:2,total:{value:8}});
  });
  it('uses the owner UID even when another class has the same pool, without duplicating granted uses', () => {
    const f = fixture();
    for (const name of ['Gift','Training']) {
      const row = f.find('classFeature',name);
      row.data['resources'] = [{type:'dicePool',name:'Energy Die',count:'2 * PB',number:1,
        faces:'(6 + ((ceil((<$level$> + 2) / 6) - 1) * 2))',recharge:'restLong'}];
    }
    const feature = f.find('classFeature','Greater Gift');
    feature.data['immune'] = ['fire'];
    feature.foundry = {activities:[{activation:{type:'bonus'},range:{units:'ft',value:30},
      healing:{number:1,denomination:10,types:['healing'],bonus:'@classes.mage.levels'},consumption:{targets:[
      {type:'itemUses',value:'2',target:{prop:'classFeature',uid:'Gift|Mage|TEST|1'}}
    ]}}],system:{'uses.max':'@prof','uses.recovery':[{period:'lr',type:'recoverAll'},{period:'sr',type:'formula',formula:'1'}]}};
    const run = (sheet=f.sheet) => previewClassWizard(sheet,f.state,f.revision,f.index).sheet;
    const first = run();
    expect(first.resources).toHaveLength(2);
    const pool = first.resources!.find(r=>r.total.kind==='proficiency-bonus')!;
    expect(pool).toMatchObject({mode:'both',note:'1d6',recovery:'LONG_REST',total:{multiplier:2}});
    const granted = first.features!.find(x=>x.name==='Greater Gift')!;
    expect(granted.resourceLinks).toEqual([{resourceId:pool.id,amount:2}]);
    expect(granted.combatHint).toMatchObject({actionType:'BONUS',range:'30 ft',damageOrHeal:'1d10 + 3 healing'});
    expect(first.character?.immunities).toEqual(['Fire damage']);
    expect(granted.uses).toMatchObject([{freeUsesRegainCondition:'SHORT_REST_ONE'}]);
    granted.uses![0].used=1;
    const next = run(first);
    expect(next.resources).toHaveLength(2);
    expect(next.features!.find(x=>x.name==='Greater Gift')?.uses).toMatchObject([{used:1}]);
  });
});
