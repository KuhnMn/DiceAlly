import { normalizeProficiencies } from '../models/character-proficiencies';
import { validateResources } from '../models/source-resources';
import type { ExportedCharacter } from '../models/character.model';
import { validateSpeciesEntity } from '../content/species-compatibility';
import { decodeCharacterSpeeds } from '../models/character-speed';
import { wizardFingerprint } from '../editor/wizard-fingerprint';
import { validateObjectCompanions } from '../models/companions';
import { validateSourceAbilities } from '../models/feature-source-abilities';
import { applyAbilityBonuses, validateAbilityBonusState } from '../models/ability-score-bonuses';
import { validateUsesTotal } from '../models/uses-total';
import { migrateCharacterUses } from '../models/uses-migration';

/** Android's installation identity has no role in account-owned characters. Never persist or export it. */
export function portableCharacter(input: ExportedCharacter): ExportedCharacter {
  const sheet = structuredClone(input);
  migrateCharacterUses(sheet);
  if (sheet.character) {
    normalizeProficiencies(sheet.character);
    const previous: unknown = sheet.character.speeds;
    sheet.character.speeds = decodeCharacterSpeeds(previous);
    // Move old per-mode wizard bookkeeping to stable list-entry paths without losing manual edits.
    if (previous && !Array.isArray(previous) && typeof previous === 'object' && sheet.creatorWizard) {
      for (const baseline of sheet.creatorWizard.baseline) {
        if (baseline.path[0] !== 'character' || baseline.path[1] !== 'speeds') continue;
        const mode = baseline.path[2];
        const entry = sheet.character.speeds?.find(speed => speed.id === mode);
        const old = (previous as Record<string, unknown>)[mode];
        const unchanged = wizardFingerprint(old) === (baseline.editFingerprint ?? baseline.fingerprint);
        baseline.path = ['speeds', mode];
        if (unchanged) { baseline.fingerprint = wizardFingerprint(entry); baseline.editFingerprint = wizardFingerprint(entry); }
      }
      sheet.creatorWizard.protectedPaths = sheet.creatorWizard.protectedPaths.map(path => path[0] === 'character' && path[1] === 'speeds' ? ['speeds', path[2]] : path);
    }
  }
  validateSpeciesEntity(sheet.species?.entity);
  validateObjectCompanions(sheet.objects);
  validateResources(sheet);
  for (const entry of [...sheet.features ?? [], ...sheet.spells ?? [], ...sheet.inventory ?? [],
    ...sheet.monsters ?? [], ...sheet.objects ?? [], ...(sheet.species ? [sheet.species] : [])]) {
    for (const uses of entry.uses ?? []) validateUsesTotal(uses.total);
  }
  validateAbilityBonusState(sheet);
  applyAbilityBonuses(sheet);
  for (const source of sheet.character?.featureSources ?? []) validateSourceAbilities(source);
  Reflect.deleteProperty(sheet, 'installationId');
  return sheet;
}
