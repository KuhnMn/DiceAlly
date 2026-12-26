import { emptyBasicCharacter } from './basic-info';
import { toggleWizardRelease, mergeWizardPrefill, PrefillValue, WizardState } from './wizard-prefill';
import { applyAbilityBonuses, asiBonusOptions, setAbilityBonusesEnabled } from '../models/ability-score-bonuses';

const state = (): WizardState => ({ revisionId: 'test', classes: [], answers: {}, options: {}, baseline: [], protectedPaths: [] });
const hp: PrefillValue = { path: ['character', 'maxHp'], value: 20, scope: 'hp', label: 'Maximum HP' };

describe('Wizard manual edit override', () => {
  it('unlocks an unchanged value immediately without scheduling a handover', () => {
    const sheet = mergeWizardPrefill(emptyBasicCharacter(), state(), [hp]).sheet;
    const history = sheet.creatorWizard!;
    history.baseline[0].locked = true;
    const next = mergeWizardPrefill(sheet, history, [hp]).sheet;
    toggleWizardRelease(next, hp.path);
    expect(next.creatorWizard!.baseline[0].locked).toBeUndefined();
    expect(next.creatorWizard!.protectedPaths).toEqual([]);
    expect(next.creatorWizard!.releasedValues).toBeUndefined();
  });

  it('keeps an explicit lock across updates until a release or deletion', () => {
    const first = mergeWizardPrefill(emptyBasicCharacter(), state(), [hp]).sheet;
    first.creatorWizard!.baseline[0].locked = true;
    const next = mergeWizardPrefill(first, first.creatorWizard!, [{...hp, value: 30}]).sheet;
    expect(next.character!.maxHp).toBe(20);
    expect(next.creatorWizard!.baseline[0].locked).toBe(true);
    toggleWizardRelease(next, hp.path);
    const released = mergeWizardPrefill(next, next.creatorWizard!, [{...hp, value: 30}]).sheet;
    expect(released.character!.maxHp).toBe(30);
    expect(released.creatorWizard!.baseline[0].locked).toBeUndefined();
    delete first.character!.maxHp;
    expect(mergeWizardPrefill(first, first.creatorWizard!, [hp]).sheet.creatorWizard!.baseline[0].locked).toBeUndefined();
  });

  it('can undo a first handover without leaving a wizard history on a manual character', () => {
    const sheet = emptyBasicCharacter();
    sheet.character!.maxHp = 15;
    toggleWizardRelease(sheet, hp.path);
    expect(mergeWizardPrefill(sheet, state(), [hp]).sheet.character!.maxHp).toBe(20);
    toggleWizardRelease(sheet, hp.path);
    expect(sheet.creatorWizard).toBeUndefined();
    expect(sheet.character!.maxHp).toBe(15);
  });

  it('releases only the selected entry, even with equal values, and respects subsequent edits', () => {
    const sense = { path: ['character', 'senses', 'Sight'], value: 30, scope: 'hp', label: 'Sight' };
    const sheet = mergeWizardPrefill(emptyBasicCharacter(), state(), [hp, sense]).sheet;
    const history = sheet.creatorWizard!;
    history.protectedPaths = [hp.path, sense.path];
    toggleWizardRelease(sheet, hp.path);
    const disabled = mergeWizardPrefill(sheet, { ...history, options: { hp: false } }, [hp, sense]).sheet;
    expect(disabled.creatorWizard!.releasedValues).toEqual(history.releasedValues);
    const next = mergeWizardPrefill(disabled, history, [hp, sense]).sheet;
    expect(next.creatorWizard!.protectedPaths).toEqual([sense.path]);
    expect(next.creatorWizard!.releasedValues).toBeUndefined();
    const updated = mergeWizardPrefill(next, history, [{ ...hp, value: 25 }, { ...sense, value: 60 }]).sheet;
    expect(updated.character!.maxHp).toBe(25);
    expect(updated.character!.senses!['Sight']).toBe(30);
    sheet.character!.maxHp = 21;
    expect(mergeWizardPrefill(sheet, history, [hp]).sheet.character!.maxHp).toBe(21);
  });

  it('restores a removed language without a release', () => {
    const language = { path: ['languages', 'Elvish'], value: 'Elvish', scope: 'proficiencies', label: 'Elvish' };
    const sheet = mergeWizardPrefill(emptyBasicCharacter(), state(), [language]).sheet;
    sheet.character!.proficiencies!.languages = [];
    const history = sheet.creatorWizard!;
    expect(mergeWizardPrefill(sheet, history, [language]).sheet.character!.proficiencies!.languages).toEqual(['Elvish']);
  });

  it('retains hidden presentation state while updating generated definitions', () => {
    const original = emptyBasicCharacter();
    const feature: PrefillValue = { path: ['features', 'gift'], value: { editorId: 'gift', name: 'Gift' }, scope: 'features', label: 'Gift' };
    const initial = mergeWizardPrefill(original, state(), [feature]).sheet;
    initial.features![0].hidden = true;
    const updated = mergeWizardPrefill(initial, initial.creatorWizard!, [{ ...feature, value: { editorId: 'gift', name: 'Updated Gift' } }]).sheet;
    expect(updated.features![0]).toMatchObject({ name: 'Updated Gift', hidden: true });
    expect(mergeWizardPrefill(updated, updated.creatorWizard!, []).sheet.features![0].hidden).toBe(true);
  });
  it('transfers ability bonus choices and custom definitions when adopting a feature under a wizard identity', () => {
    const original = emptyBasicCharacter();
    original.features = [{ editorId: 'manual', name: 'Gift', source: 'TEST', featureType: 'FEAT', notes: [{ tag: 'Keep', notes: ['My note'] }] }];
    setAbilityBonusesEnabled(original, true);
    original.abilityBonuses!.choices['feature:manual'] = { chosen: ['str'] };
    original.abilityBonuses!.custom['feature:manual'] = [asiBonusOptions()[0]];
    applyAbilityBonuses(original);
    const feature: PrefillValue = { path: ['features', 'wizard'], value: { ...original.features[0], editorId: 'wizard' }, scope: 'features', label: 'Gift' };
    const adopted = mergeWizardPrefill(original, state(), [feature], ['features']).sheet;
    applyAbilityBonuses(adopted);
    expect(adopted.features).toHaveLength(1);
    expect(adopted.features![0].editorId).toBe('wizard');
    expect(adopted.abilityBonuses!.choices['feature:wizard'].chosen).toEqual(['str']);
    expect(adopted.abilityBonuses!.custom['feature:wizard']).toEqual(original.abilityBonuses!.custom['feature:manual']);
    expect(adopted.abilityBonuses!.choices['feature:manual']).toBeUndefined();
    expect(adopted.character!.abilityScores!.strength).toBe(12);
    expect(adopted.features![0].notes).toEqual(original.features[0].notes);
    expect(original.features[0].editorId).toBe('manual');
  });

  it('distinguishes existing values without wizard history from detected edits to generated values', () => {
    const imported = emptyBasicCharacter(); imported.character!.maxHp = 20;
    const existing = mergeWizardPrefill(imported, state(), [hp]);
    expect(existing.changes[0]).toMatchObject({ action: 'Keep', keepReason: 'existing' });
    expect(existing.sheet.character!.maxHp).toBe(20);
    const generated = mergeWizardPrefill(emptyBasicCharacter(), state(), [hp]).sheet;
    generated.character!.maxHp = 50;
    const edited = mergeWizardPrefill(generated, generated.creatorWizard!, [hp]);
    expect(edited.changes[0]).toMatchObject({ action: 'Keep', keepReason: 'edited' });
    expect(edited.sheet.character!.maxHp).toBe(50);
    expect(edited.sheet.creatorWizard!.baseline.every(entry => !('keepReason' in entry))).toBe(true);
  });

  it('preserves manual values by default and replaces protected edits only when enabled', () => {
    const original = emptyBasicCharacter(); original.character!.maxHp = 50;
    const kept = mergeWizardPrefill(original, state(), [hp]);
    expect(kept.sheet.character!.maxHp).toBe(50);
    expect(kept.changes[0].action).toBe('Keep');
    const overridden = mergeWizardPrefill(kept.sheet, kept.sheet.creatorWizard!, [hp], ['hp']);
    expect(overridden.sheet.character!.maxHp).toBe(20);
    expect(overridden.changes[0].action).toBe('Update');
    expect(overridden.sheet.creatorWizard!.protectedPaths).not.toContainEqual(hp.path);
    expect(original.character!.maxHp).toBe(50);
  });

  it('restores manually removed wizard entries and respects unselected sections', () => {
    const feature: PrefillValue = { path: ['features', 'generated'], value: { editorId: 'generated', name: 'Gift' }, scope: 'features', label: 'Gift' };
    const initial = mergeWizardPrefill(emptyBasicCharacter(), state(), [feature]).sheet;
    initial.features = [];
    initial.creatorWizard!.protectedPaths = [feature.path];
    const disabled = { ...initial.creatorWizard!, options: { features: false } };
    const skipped = mergeWizardPrefill(initial, disabled, [feature]).sheet;
    expect(skipped.features).toEqual([]);
    expect(skipped.creatorWizard!.baseline).toEqual([]);
    expect(skipped.creatorWizard!.protectedPaths).toEqual([]);
    const restored = mergeWizardPrefill(initial, initial.creatorWizard!, [feature]);
    expect(restored.changes[0].action).toBe('Fill');
    expect(restored.sheet.features).toHaveLength(1);
    expect(restored.sheet.creatorWizard!.protectedPaths).toEqual([]);
  });

  it('refills untrained skills and detaches edits when their grant expires', () => {
    const skill = { path: ['character', 'proficiencies', 'skills', 'STEALTH'], scope: 'proficiencies', label: 'Stealth', value: 'PROFICIENT' };
    const sheet = mergeWizardPrefill(emptyBasicCharacter(), state(), [skill]).sheet;
    sheet.character!.proficiencies!.skills!['STEALTH'] = 'NONE';
    sheet.creatorWizard!.protectedPaths = [skill.path];
    const restored = mergeWizardPrefill(sheet, sheet.creatorWizard!, [skill]).sheet;
    expect(restored.character!.proficiencies!.skills!['STEALTH']).toBe('PROFICIENT');
    restored.character!.proficiencies!.skills!['STEALTH'] = 'HALF';
    const manual = mergeWizardPrefill(restored, restored.creatorWizard!, []).sheet;
    expect(manual.character!.proficiencies!.skills!['STEALTH']).toBe('HALF');
    expect(manual.creatorWizard!.baseline).toEqual([]);
    expect(manual.creatorWizard!.protectedPaths).toEqual([]);
  });

  it('replaces a matching manually added feature without duplication and keeps annotations and combat links', () => {
    const original = emptyBasicCharacter();
    original.features = [{ editorId: 'manual', name: 'Gift', source: 'TEST', featureSourceName: 'Mage',
      notes: [{ tag: 'Notes', notes: ['Keep me'] }], uses: [{ total: { kind: 'fixed', value: 3 }, used: 2 }] }];
    original.combatActions = [{ name: 'Gift action', actionType: 'ACTION', linkedResourceType: 'CLASS_FEATURE', linkedResource: { editorId: 'manual', name: 'Gift' } }];
    const value: PrefillValue = { path: ['features', 'generated'], scope: 'features', label: 'Gift',
      value: { editorId: 'generated', name: 'Gift', source: 'TEST', featureSourceName: 'Mage', userAdded: false } };
    expect(mergeWizardPrefill(original, state(), [value]).changes[0]).toMatchObject({ action: 'Keep', keepReason: 'matching' });
    const overridden = mergeWizardPrefill(original, state(), [value], ['features']);
    expect(overridden.sheet.features).toHaveLength(1);
    expect(overridden.sheet.features![0]).toMatchObject({ editorId: 'generated', userAdded: false });
    expect(overridden.sheet.features![0].notes).toEqual(original.features[0].notes);
    expect(overridden.sheet.features![0].uses).toEqual(original.features[0].uses);
    expect(overridden.sheet.combatActions![0].linkedResource!.editorId).toBe('generated');
    expect(overridden.changes[0].action).toBe('Update');
  });

  it('replaces edited generated definitions without resetting slot usage', () => {
    const slots: PrefillValue = { path: ['slots', 'Mage', '1'], scope: 'spells', label: 'Level 1 slots', value: { level: 1, total: 4, used: 0 } };
    const original = mergeWizardPrefill(emptyBasicCharacter(), state(), [slots]).sheet;
    original.character!.spellSlots!['Mage'][0] = { level: 1, total: 10, used: 3 };
    const overridden = mergeWizardPrefill(original, original.creatorWizard!, [slots], ['spells']);
    expect(overridden.sheet.character!.spellSlots!['Mage'][0]).toEqual({ level: 1, total: 4, used: 3 });
  });

  it('overrides only the requested sections and keeps unrelated manual edits protected', () => {
    const sheet = emptyBasicCharacter();
    sheet.character!.maxHp = 50;
    sheet.character!.level = 8;
    const level: PrefillValue = { path: ['character', 'level'], value: 3, scope: 'level', label: 'Level' };
    const result = mergeWizardPrefill(sheet, state(), [hp, level], ['hp']);
    expect(result.sheet.character!.maxHp).toBe(20);
    expect(result.sheet.character!.level).toBe(8);
    expect(result.changes.map(change => change.action)).toEqual(['Update', 'Keep']);
  });
});
