import { AbilityBonusState, abilityBonusSources, calculateAbilityBonuses, featureBonusSourceId, resolveAbilityBonus } from '../models/ability-score-bonuses';
import { ExportedCharacter } from '../models/character.model';

export type WizardBonusEdit = {
  choice?: AbilityBonusState['choices'][string];
  custom?: AbilityBonusState['custom'][string];
};

// Apply edits only to sources retained by the merge. A replaced feat must not
// leave an orphaned choice or transfer its bonuses to a different feat.
export function applyWizardBonusEdits(sheet: ExportedCharacter, edits: ReadonlyMap<string, WizardBonusEdit>) {
  const state = sheet.abilityBonuses;
  if (!state?.enabled || !edits.size) return;
  for (const { id } of abilityBonusSources(sheet)) {
    const edit = edits.get(id);
    if (!edit) continue;
    if (edit.choice) state.choices[id] = structuredClone(edit.choice);
    else delete state.choices[id];
    if (edit.custom) state.custom[id] = structuredClone(edit.custom);
    else delete state.custom[id];
  }
}

export function wizardBonuses(sheet: ExportedCharacter) {
  const state = sheet.abilityBonuses;
  if (!state?.enabled) return [];
  const { contributions } = calculateAbilityBonuses(sheet);
  const features = new Map(sheet.features?.map(feature => [featureBonusSourceId(feature), feature]));
  return abilityBonusSources(sheet).flatMap(source => {
    const background = source.kind === 'Background';
    const configured = source.options.length || source.error;
    if (!configured && !background) return [];
    const { id, name, kind } = source;
    const feature = features.get(id);
    const level = feature?.acquiredAtLevel;
    const label = [name, level ? feature?.featureSourceName : '', level ? 'Level ' + level : ''].filter(Boolean).join(' · ');
    const result = resolveAbilityBonus(source, state.choices[id]);
    const pending = !!configured && !result.ready;
    const summary = contributions.filter(c => c.sourceId === id)
      .map(c => c.ability.toUpperCase() + ' ' + (c.applied >= 0 ? '+' : '') + c.applied + (c.applied !== c.requested ? ' (capped)' : ''))
      .join(' · ');
    const contentKey = (background ? sheet.background : kind === 'Species' ? sheet.species : feature)?.contentReference?.key;
    return [{ id, label, kind, pending, contentKey, summary: summary || (configured ? result.status : 'No bonus') }];
  });
}
