import { linkItemSpell } from './item-spell-choice';
import { facilitySnapshot } from './facility-selection';
import type { BasicActionCache } from '../content/basic-action-descriptions';
import { ContentRecord, ImportRevision, JsonObject, entityKey } from '../content/content.model';
import { characterOptionSourceData } from '../content/character-option-adapter';
import { ContentReference, ExportedCharacter } from '../models/character.model';
import { canonicalDocument } from '../rules/canonical-document';
import { contentReference, speciesSnapshot } from './editor-content-helpers';
import { createFeatureEntry } from './feature-selection';
import { createInventoryEntry } from './item-selection';
import { createMonsterEntry } from './monster-selection';
import { spellSnapshot } from './spell-selection';
import { prepareCharacterReferenceDescriptions } from '../content/character-reference-descriptions';
import { createObjectEntry } from './object-selection';
import { applyAbilityBonuses } from '../models/ability-score-bonuses';
import { wizardFingerprint } from './wizard-fingerprint';
import { hasChildren } from './wizard-ownership';

export interface DescriptionRefreshResult {
  sheet: ExportedCharacter;
  refreshed: number;
  skipped: { name: string; reason: string }[];
}

type LinkedEntry = { name?: string; source?: string; contentReference?: ContentReference };

function wizardRefreshTracker(history: ExportedCharacter['creatorWizard']) {
  const baselines = new Map(history?.baseline.map(entry => [JSON.stringify(entry.path), entry]));
  return (path: string[], before: LinkedEntry | undefined, after: LinkedEntry) => {
    if (!history || !before) return;
    const key = JSON.stringify(path);
    const baseline = baselines.get(key);
    const releases = history.releasedValues;
    // Only advance comparisons that still matched before this library update.
    // Notes, trackers and links retain their independent history.
    if (baseline) {
      const field = baseline.editFingerprint ? 'editFingerprint' : 'fingerprint';
      const definitionOnly = hasChildren(path);
      if (baseline[field] === wizardFingerprint(before, definitionOnly)) {
        baseline[field] = wizardFingerprint(after, definitionOnly);
      }
    }
    if (baseline?.editFingerprint || releases?.[key]) {
      const previous = wizardFingerprint(before);
      if (baseline?.fingerprint === previous) baseline.fingerprint = wizardFingerprint(after);
      if (releases?.[key] === previous) releases[key] = wizardFingerprint(after);
    }
  };
}

/** Refresh detached definitions only. Character choices, annotations and play state remain authored state. */
export async function refreshCharacterDescriptions(
  sheet: ExportedCharacter, cache: BasicActionCache, revision: ImportRevision,
): Promise<DescriptionRefreshResult> {
  const result: DescriptionRefreshResult = { sheet: structuredClone(sheet), refreshed: 0, skipped: [] };
  const refreshWizard = wizardRefreshTracker(result.sheet.creatorWizard);
  const records = new Map<string, Promise<ContentRecord | undefined>>();
  const get = (key: string) => {
    let record = records.get(key);
    if (!record) { record = cache.get(revision.id, key); records.set(key, record); }
    return record;
  };
  const find = async (entry: LinkedEntry, kinds: string[], identity: JsonObject = {}): Promise<ContentRecord | undefined> => {
    const skip = (reason: string) => { result.skipped.push({ name: entry.name ?? 'Unnamed entry', reason }); return undefined; };
    const reference = entry.contentReference;
    if (reference) {
      if (reference.sourceIdentity !== revision.sourceIdentity) return skip('Belongs to a different content library');
      const record = await get(reference.key);
      if (!record || !kinds.includes(record.kind)) return skip('Not found in the current library');
      return record;
    }
    if (entry.source?.toLowerCase() === 'custom') return skip('Custom entry');
    // Portable imports may lack provenance. Require exact publication and every feature qualifier.
    const name = entry.name ?? identity['name'];
    const source = entry.source ?? identity['source'];
    if (!name || !source) return skip('No exact name and publication');
    const matches: ContentRecord[] = [];
    for (const kind of kinds) {
      if (['classFeature', 'subclassFeature'].includes(kind)
        && (!identity['className'] || !identity['classSource'] || identity['level'] == null)) continue;
      if (kind === 'subclassFeature' && (!identity['subclassShortName'] || !identity['subclassSource'])) continue;
      const record = await get(entityKey(kind, { ...identity, name, source }));
      if (record && record.kind === kind) matches.push(record);
    }
    return matches.length === 1 ? matches[0] : skip(matches.length ? 'Ambiguous identity' : 'No exact match in the current library');
  };
  const updated = (entry: LinkedEntry, record: ContentRecord) => {
    entry.contentReference = contentReference(record, revision);
    result.refreshed++;
  };

  for (const [index, spell] of (result.sheet.spells ?? []).entries()) {
    const record = await find(spell, ['spell']);
    if (!record) continue;
    spell.entity = spellSnapshot(record);
    updated(spell, record);
    if (spell.editorId) refreshWizard(['spells', spell.editorId], sheet.spells?.[index], spell);
  }
  for (const [index, feature] of (result.sheet.features ?? []).entries()) {
    const entity = feature.featureEntity;
    const kinds = feature.contentReference ? ['classFeature', 'subclassFeature', 'feat', 'optionalfeature']
      : feature.featEntity || feature.featureType === 'FEAT' ? ['feat']
      : feature.optionalFeatureEntity || feature.featureType === 'OPTIONAL_FEATURE' ? ['optionalfeature']
      : entity?.subclassShortName ? ['subclassFeature'] : ['classFeature', 'subclassFeature'];
    const record = await find(feature, kinds, entity ? {
      className: entity.className, classSource: entity.classSource, level: entity.level,
      ...(entity.subclassShortName ? { subclassShortName: entity.subclassShortName } : {}),
      ...(entity.subclassSource ? { subclassSource: entity.subclassSource } : {}),
    } : {});
    if (!record) continue;
    const fresh = createFeatureEntry(record, revision);
    delete feature.featureEntity; delete feature.featEntity; delete feature.optionalFeatureEntity;
    feature.featureEntity = fresh.featureEntity;
    if (feature.acquiredAtLevel !== undefined && feature.featureEntity) feature.featureEntity.level = feature.acquiredAtLevel;
    feature.featEntity = fresh.featEntity;
    feature.optionalFeatureEntity = fresh.optionalFeatureEntity;
    updated(feature, record);
    if (feature.editorId) refreshWizard(['features', feature.editorId], sheet.features?.[index], feature);
  }
  for (const item of result.sheet.inventory ?? []) {
    if (item.isDummy) { result.skipped.push({ name: item.name, reason: 'Custom entry' }); continue; }
    const record = await find(item, ['item']);
    if (!record) continue;
    const refreshedItem = await createInventoryEntry(cache, record, revision);
    const previousPools = new Set(item.entity?.attachedSpells?.flatMap(spell => spell.casts?.map(cast => cast.pool) ?? []));
    for (const use of refreshedItem.uses ?? []) {
      if (use.itemPool && use.itemPool !== 'charges' && !previousPools.has(use.itemPool) && !item.uses?.some(old => old.itemPool === use.itemPool)) {
        (item.uses ??= []).push(use);
      }
    }
    for (const choice of item.entity?.attachedSpells ?? []) {
      if (choice.selectedByUser) linkItemSpell(refreshedItem, choice);
    }
    item.entity = refreshedItem.entity;
    updated(item, record);
  }
  for (const monster of result.sheet.monsters ?? []) {
    const record = await find(monster, ['monster']);
    if (!record) continue;
    monster.entity = createMonsterEntry(record, revision).entity;
    updated(monster, record);
  }
  const species = result.sheet.species;
  if (species) {
    const record = await find(species, ['species']);
    if (record) {
      species.entity = speciesSnapshot(record);
      updated(species, record);
      refreshWizard(['species'], sheet.species, species);
    }
  }
  const background = result.sheet.background;
  if (background) {
    const record = await find(background, ['background']);
    if (record) {
      background.entity = characterOptionSourceData(record);
      updated(background, record);
      refreshWizard(['background'], sheet.background, background);
    }
  }
  for (const object of result.sheet.objects ?? []) {
    const record = await find(object, ['object']);
    if (!record) continue;
    object.entity = createObjectEntry(record, revision).entity;
    updated(object, record);
  }
  for (const facility of result.sheet.bastion?.facilities ?? []) {
    const record = await find(facility, ['facility']);
    if (!record) continue;
    facility.entity = facilitySnapshot(record);
    updated(facility, record);
  }
  result.refreshed += await prepareCharacterReferenceDescriptions(result.sheet, cache, revision, true);
  // Exercise the same bounded serializer used by the editor before committing the replacement draft.
  applyAbilityBonuses(result.sheet);
  canonicalDocument(result.sheet);
  return result;
}
