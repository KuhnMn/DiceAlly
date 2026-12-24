import { ExportedCharacter } from '../models/character.model';
import { abilityBonusSources, featureBonusSourceId } from '../models/ability-score-bonuses';
import { wizardFingerprint } from './wizard-fingerprint';
import type { PrefillChange, PrefillValue, WizardState } from './wizard-prefill';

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
  if (!state.speciesKey || state.speciesKey === key) return state.speciesKey;
  const annotated = existing?.uses?.length || existing?.notes?.some(group =>
    group.tag !== 'Choices' || group.wizardChoiceHash !== wizardFingerprint(group.notes));
  const edited = baseline
    ? wizardFingerprint(existing, true) !== (baseline.editFingerprint ?? baseline.fingerprint)
    : !!existing;
  const protectedSpecies = saved?.protectedPaths.some(path => path[0] === 'species');
  if (annotated || (!override && (edited || protectedSpecies))) {
    notices.push(annotated
      ? 'Kept ' + existing?.name + ' and its notes or trackers. Change the species in Species & Features to review them first.'
      : 'Kept your species choice. Enable Override edits for Species & Movement to use the new selection.');
    return key;
  }
  return state.speciesKey;
}

/** An obsolete feat may be retained for its notes. Only resume a bonus we paused ourselves. */
export function reconcileFeatBonuses(sheet: ExportedCharacter, values: PrefillValue[], changes: PrefillChange[], notices: string[]) {
  const state = sheet.creatorWizard, bonuses = sheet.abilityBonuses;
  if (!state || !bonuses || state.options['features'] === false) return;
  const desired = new Set(values.filter(entry => entry.path[0] === 'features').map(entry => entry.path[1]));
  const kept = new Set(changes.filter(change => change.action === 'Keep' && change.path[0] === 'features')
    .map(change => change.path[1]));
  const previous = new Set(state.pausedFeatBonuses);
  const configured = new Set(abilityBonusSources(sheet).filter(source => source.options.length || source.error).map(source => source.id));
  const paused: string[] = [];
  for (const feature of sheet.features ?? []) {
    if (!feature.editorId || !feature.featEntity) continue;
    const id = featureBonusSourceId(feature);
    const choice = bonuses.choices[id];
    if (desired.has(feature.editorId)) {
      if (previous.has(id) && choice?.disabled) {
        delete choice.disabled;
        notices.push(feature.name + ' is selected again. Its stat bonus is active.');
      }
      continue;
    }
    if (!kept.has(feature.editorId) || !configured.has(id)) continue;
    if (previous.has(id)) {
      if (choice?.disabled) paused.push(id);
    } else if (!choice?.disabled) {
      bonuses.choices[id] = { ...choice, disabled: true };
      paused.push(id);
      notices.push('Kept ' + feature.name + ' with its edits. Its stat bonus is off because the feat is no longer selected.');
    }
  }
  if (paused.length) state.pausedFeatBonuses = paused;
  else delete state.pausedFeatBonuses;
}
