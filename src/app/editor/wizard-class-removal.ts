import { featureBonusSourceId } from '../models/ability-score-bonuses';
import { ExportedCharacter } from '../models/character.model';
import { wizardEditorId } from './editor-identity';
import { wizardFingerprint } from './wizard-fingerprint';
import type { PrefillChange, PrefillValue, WizardState } from './wizard-prefill';

/** Work only on a detached proposal. Dropping a whole class also retires its dependent entries. */
export function removeClassSources(sheet: ExportedCharacter, state: WizardState, identity: string, values: PrefillValue[]) {
  const removed = sheet.creatorWizard?.classes.filter(old => !state.classes.some(row => row.classKey === old.classKey)) ?? [];
  const changes: PrefillChange[] = [];
  if (!removed.length) return changes;
  const ids = new Set(removed.flatMap(row => [row.classKey, row.subclassKey].filter(Boolean)
    .map(key => wizardEditorId('source', identity, row.selectionId, key!))));
  const shared = wizardEditorId('shared-source', identity);
  if (!values.some(v => v.path[0] === 'sources' && v.path[1] === shared)) ids.add(shared);
  const character = sheet.character!;
  const names = new Set<string>();
  const entries = new Set<string>();
  const pools = new Set<string>();
  const drop = (path: string[], label: string) => {
    changes.push({ path, label, action: 'Remove' });
    return false;
  };
  if (Array.isArray(character.hitDice)) {
    const retired = new Set(sheet.creatorWizard?.baseline.filter(entry => entry.path[0] === 'dice'
      && !values.some(v => v.path[0] === 'dice' && v.path[1] === entry.path[1])).map(entry => entry.path[1]));
    character.hitDice = character.hitDice.filter(die => !retired.has(die.dieType)
      || drop(['dice', die.dieType], die.dieType + ' hit dice'));
  }
  if (character.featureSources) character.featureSources = character.featureSources.filter(source => {
    if (!source.editorId || !ids.has(source.editorId)) return true;
    if (source.name) names.add(source.name);
    return drop(['sources', source.editorId], source.name ?? 'Class source');
  });
  // Name-based references can still belong to another source with the same display name.
  for (const source of character.featureSources ?? []) if (source.name) names.delete(source.name);
  for (const name of names) {
    for (const slot of character.spellSlots?.[name] ?? []) drop(['slots', name, String(slot.level)], name + ' level ' + slot.level);
    if (character.spellSlots) delete character.spellSlots[name];
  }
  if (sheet.resources) sheet.resources = sheet.resources.filter(pool => {
    if (!ids.has(pool.sourceId)) return true;
    pools.add(pool.id);
    if (state.resourceImports) delete state.resourceImports[pool.id];
    return drop(['resources', pool.id], pool.name);
  });
  if (sheet.features) sheet.features = sheet.features.filter(feature => {
    if (!feature.featureSourceName || !names.has(feature.featureSourceName)) return true;
    const surviving = values.find(value => value.path[0] === 'features' && value.path[1] === feature.editorId);
    if (surviving) {
      // Reassigning ownership alone must not count as a manual definition edit.
      const prior = sheet.creatorWizard?.baseline.find(row => row.path[0] === 'features' && row.path[1] === feature.editorId);
      const unchanged = prior && wizardFingerprint(feature, true) === (prior.editFingerprint ?? prior.fingerprint);
      feature.featureSourceName = (surviving.value as typeof feature).featureSourceName;
      if (unchanged) prior.editFingerprint = wizardFingerprint(feature, true);
      return true;
    }
    if (feature.editorId) entries.add(feature.editorId);
    if (sheet.abilityBonuses) {
      const key = featureBonusSourceId(feature);
      delete sheet.abilityBonuses.choices[key];
      delete sheet.abilityBonuses.custom[key];
    }
    return drop(['features', feature.editorId ?? ''], feature.name);
  });
  if (sheet.spells) sheet.spells = sheet.spells.filter(spell => {
    if (!spell.castingSourceName || !names.has(spell.castingSourceName)) return true;
    if (spell.editorId) entries.add(spell.editorId);
    return drop(['spells', spell.editorId ?? ''], spell.name);
  });
  for (const entry of [...(sheet.features ?? []), ...(sheet.spells ?? [])]) {
    if (entry.resourceLinks) entry.resourceLinks = entry.resourceLinks.filter(link => !pools.has(link.resourceId));
  }
  for (const action of sheet.combatActions ?? []) {
    if (!action.linkedResource?.editorId || !entries.has(action.linkedResource.editorId)) continue;
    delete action.linkedResource;
    delete action.sourceSnapshot;
    action.linkedResourceType = 'OTHER';
  }
  return changes;
}
