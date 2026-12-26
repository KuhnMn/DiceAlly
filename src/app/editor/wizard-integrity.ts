import { ExportedCharacter, FeatureEntryFull } from '../models/character.model';
import { featureBonusSourceId } from '../models/ability-score-bonuses';
import { canApply, wizardDecision } from './wizard-ownership';
import type { WizardState } from './wizard-prefill';

/** Resolve the identity before calculating movement, languages, feats and spells. */
export function effectiveSpecies(sheet: ExportedCharacter, state: WizardState, override: boolean, notices: string[]) {
  const existing = sheet.species;
  const key = existing?.contentReference?.key;
  const saved = sheet.creatorWizard;
  const baseline = saved?.baseline.find(item => item.path[0] === 'species');
  if (state.options['species'] === false) {
    // Existing grants still belong to the saved species, never to a pending selection.
    return baseline && saved?.speciesKey === key ? key : undefined;
  }
  if (!existing || state.speciesKey === key) return state.speciesKey;
  const protectedSpecies = saved?.protectedPaths.some(path => path[0] === 'species');
  if (!override && !canApply(wizardDecision(baseline, existing, protectedSpecies))) {
    notices.push('Kept your species choice. Use the icon beside your species in the Creator to allow a wizard update.');
    return key;
  }
  return state.speciesKey;
}

/** Detach bookmarks for any retired entry and answers for a superseded feat. */
export function clearRetiredEntry(sheet: ExportedCharacter, feature: FeatureEntryFull, kind: string, owner: string | undefined,
  answers: WizardState['answers']) {
  if (sheet.abilityBonuses && kind !== 'spells') {
    const id = kind === 'species' ? 'species:' + (feature.contentReference?.key ?? feature.name) : featureBonusSourceId(feature);
    delete sheet.abilityBonuses.choices[id];
    delete sheet.abilityBonuses.custom[id];
  }
  // Combat actions are independently authored. Keep their text without a stale link.
  for (const action of sheet.combatActions ?? []) {
    if (!feature.editorId || action.linkedResource?.editorId !== feature.editorId) continue;
    delete action.linkedResource;
    action.linkedResourceType = 'OTHER';
    delete action.sourceSnapshot;
  }
  const key = feature.contentReference?.key;
  if (!key || !owner) return;
  delete answers[`ability:${owner}:${key}`];
  delete answers[`blocks:${owner}:${key}`];
  for (const answer of Object.keys(answers)) {
    if (!answer.startsWith('["spell-choice",')) continue;
    try {
      const [kind, , selection, record] = JSON.parse(JSON.parse(answer)[1]);
      if (kind === 'casting-source' && selection === owner && record === key) delete answers[answer];
    } catch { /* Leave unrecognized legacy answer keys untouched. */ }
  }
}
