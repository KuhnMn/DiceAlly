import { clearReplacedFeat } from './wizard-integrity';
import { comparableWizardValue, wizardFingerprint } from './wizard-fingerprint';
import { createWizardBaseline, readWizardBookkeeping, wizardStatus } from './wizard-bookkeeping';
import { ExportedCharacter, FeatureEntryFull, SpellEntryFull, WizardOrigin } from '../models/character.model';
import { emptyBasicCharacter } from './basic-info';

export type WizardState = NonNullable<ExportedCharacter['creatorWizard']>;
export type WizardClass = WizardState['classes'][number];
export interface PrefillValue { origins?: WizardOrigin[]; repeatableFeat?: boolean; path: string[]; value: unknown; scope: string; label: string; origin?: string; combinedResourceId?: string; }
export type PrefillKeepReason = 'existing' | 'edited' | 'protected' | 'matching' | 'annotations' | 'linked';
export interface PrefillChange { path: string[]; label: string; action: 'Fill' | 'Update' | 'Remove' | 'Keep'; keepReason?: PrefillKeepReason; }

type MutableObject = Record<string, unknown>;
function objectAt(sheet: ExportedCharacter, path: string[], create = false): MutableObject | undefined {
  let current = sheet as unknown as MutableObject;
  for (const field of path) {
    if (current[field] == null) { if (!create) return; current[field] = {}; }
    if (typeof current[field] !== 'object' || Array.isArray(current[field])) return;
    current = current[field] as MutableObject;
  }
  return current;
}
function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(comparableWizardValue(left)) === JSON.stringify(comparableWizardValue(right));
}
function collection(sheet: ExportedCharacter, path: string[], create = false): { list: unknown[]; index: number } | undefined {
  const [kind, id, level] = path;
  let list: unknown[] | undefined;
  let index = -1;
  if (kind === 'features' || kind === 'spells') {
    list = sheet[kind]; if (!list && create) list = sheet[kind] = [];
    index = list?.findIndex(entry => (entry as FeatureEntryFull).editorId === id) ?? -1;
  } else if (kind === 'resources') {
    list = sheet.resources; if (!list && create) list = sheet.resources = [];
    index = sheet.resources?.findIndex(entry => entry.id === id) ?? -1;
  } else if (kind === 'speeds') {
    list = sheet.character?.speeds;
    if (!list && create) list = sheet.character!.speeds = [];
    index = sheet.character?.speeds?.findIndex(entry => entry.id === id) ?? -1;
  } else if (kind === 'sources') {
    list = sheet.character?.featureSources;
    if (!list && create) list = sheet.character!.featureSources = [];
    index = list?.findIndex(entry => (entry as { editorId?: string }).editorId === id) ?? -1;
  } else if (kind === 'dice') {
    list = Array.isArray(sheet.character?.hitDice) ? sheet.character.hitDice : undefined;
    if (!list && create) list = sheet.character!.hitDice = [];
    index = list?.findIndex(entry => (entry as { dieType?: string }).dieType === id) ?? -1;
  } else if (kind === 'slots') {
    if (create) sheet.character!.spellSlots ??= {};
    list = sheet.character?.spellSlots?.[id];
    if (!list && create) list = sheet.character!.spellSlots![id] = [];
    index = list?.findIndex(entry => (entry as { level?: number }).level === Number(level)) ?? -1;
  } else if (kind === 'saves' || kind === 'languages' || kind === 'custom') {
    if (create) sheet.character!.proficiencies ??= {};
    const field = kind === 'saves' ? 'savingThrows' : kind;
    list = sheet.character?.proficiencies?.[field];
    if (!list && create) list = sheet.character!.proficiencies![field] = [];
    index = list?.indexOf(id) ?? -1;
  } else if (kind === 'resistances' || kind === 'immunities') {
    list = sheet.character?.[kind];
    if (!list && create) list = sheet.character![kind] = [];
    index = list?.indexOf(id) ?? -1;
  }
  return list ? { list, index } : undefined;
}
export function readWizardValue(sheet: ExportedCharacter, path: string[]): unknown {
  if (path[0] === 'classes' || path[0] === 'background') return sheet[path[0]];
  if (path[0] !== 'character' && path[0] !== 'species') {
    const group = collection(sheet, path);
    if (!group || group.index < 0) return;
    return group.list[group.index];
  }
  return objectAt(sheet, path.slice(0, -1))?.[path.at(-1)!];
}

export function emptyWizardValue(path: string[], value: unknown) {
  return value == null || (path[1] === 'proficiencies' && (value === 'NONE' || value === false));
}

/** A deleted grant is an empty slot, never a permanent opt-out. */
export function forgetEmptyWizardValues(sheet: ExportedCharacter) {
  const history = sheet.creatorWizard;
  if (!history) return;
  const present = (path: string[]) => !emptyWizardValue(path, readWizardValue(sheet, path));
  history.baseline = history.baseline.filter(entry => present(entry.path));
  history.protectedPaths = history.protectedPaths.filter(present);
  if (history.releasedValues) {
    for (const key of Object.keys(history.releasedValues)) {
      let path: unknown;
      try { path = JSON.parse(key); } catch { path = null; }
      if (!Array.isArray(path) || !path.every(p => typeof p === 'string') || !present(path)) delete history.releasedValues[key];
    }
    if (!Object.keys(history.releasedValues).length) delete history.releasedValues;
  }
}

export function clearProficiency(sheet: ExportedCharacter, path: string[]) {
  if (path[0] !== 'saves' && !(path[0] === 'character' && path[1] === 'proficiencies')) return;
  write(sheet, path, undefined);
  forgetEmptyWizardValues(sheet);
}

function releaseFingerprint(path: string[], current: unknown) {
  return wizardFingerprint(current, ['spells', 'species'].includes(path[0]));
}

export function wizardReleased(sheet: ExportedCharacter, path: string[], current: unknown) {
  const hash = sheet.creatorWizard?.releasedValues?.[JSON.stringify(path)];
  return !!hash && hash === releaseFingerprint(path, current);
}

function emptyWizardState(): WizardState {
  return { revisionId: '', classes: [], answers: {}, options: {}, baseline: [], protectedPaths: [] };
}

export function toggleWizardRelease(sheet: ExportedCharacter, path: string[]) {
  const history = sheet.creatorWizard ??= emptyWizardState();
  const current = readWizardValue(sheet, path), key = JSON.stringify(path);
  const entry = history.baseline.find(row => JSON.stringify(row.path) === key);
  if (entry?.locked && !history.releasedValues?.[key]
      && wizardStatus({ ...entry, locked: undefined }, current, false) === 'Matches wizard') {
    delete entry.locked;
    history.protectedPaths = history.protectedPaths.filter(other => JSON.stringify(other) !== key);
    return;
  }
  if (!wizardReleased(sheet, path, current)) {
    (history.releasedValues ??= {})[key] = releaseFingerprint(path, current);
    return;
  }
  delete history.releasedValues![key];
  if (!Object.keys(history.releasedValues!).length) {
    delete history.releasedValues;
    if (same(history, emptyWizardState())) delete sheet.creatorWizard;
  }
}

function write(sheet: ExportedCharacter, path: string[], value: unknown) {
  if (path[0] === 'character' || path[0] === 'species') {
    const parent = objectAt(sheet, path.slice(0, -1), value !== undefined);
    if (parent) { if (value === undefined) delete parent[path.at(-1)!]; else parent[path.at(-1)!] = structuredClone(value); }
    return;
  }
  const group = collection(sheet, path, value !== undefined);
  if (!group) return;
  if (value === undefined) {
    if (group.index >= 0) group.list.splice(group.index, 1);
    // Removing the final generated level must also remove its now-empty source bucket.
    if (path[0] === 'slots' && group.list.length === 0) {
      delete sheet.character!.spellSlots![path[1]];
      if (!Object.keys(sheet.character!.spellSlots!).length) delete sheet.character!.spellSlots;
    }
  }
  else if (group.index < 0) group.list.push(structuredClone(value));
  else group.list[group.index] = structuredClone(value);
}
function collisions(sheet: ExportedCharacter, entry: PrefillValue): { editorId?: string }[] {
  if (entry.repeatableFeat && entry.path[0] === 'features') return [];
  const value = entry.value as FeatureEntryFull & SpellEntryFull;
  if (entry.path[0] === 'features') return (sheet.features ?? []).filter(feature => {
    if (feature.editorId === value.editorId) return false;
    const ref = value.contentReference;
    if (ref && feature.contentReference) {
      if (ref.key !== feature.contentReference.key || ref.sourceIdentity !== feature.contentReference.sourceIdentity) return false;
      return value.featureType === 'CLASS_FEATURE' || value.featureType === 'FEAT'
        || feature.featureSourceName === value.featureSourceName;
    }
    return !ref && !feature.contentReference && feature.name === value.name && feature.source === value.source
      && feature.featureSourceName === value.featureSourceName;
  });
  if (entry.path[0] === 'spells') return (sheet.spells ?? []).filter(spell => spell.editorId !== value.editorId
    && spell.name === value.name && spell.source === value.source && spell.castingSourceName === value.castingSourceName && spell.listType === value.listType);
  if (entry.path[0] === 'sources') return (sheet.character?.featureSources ?? []).filter(source => source.editorId !== (entry.value as { editorId: string }).editorId
    && source.name === (entry.value as { name: string }).name);
  return [];
}
function removalOrder(kind: string) {
  // Retire consumers before checking whether their counters and sources are still needed.
  if (kind === 'sources') return 2;
  if (kind === 'resources') return 1;
  return 0;
}
function hasAnnotations(value: unknown, generatedLinks?: string): boolean {
  const entry = value as FeatureEntryFull | undefined;
  const manualLinks = entry?.resourceLinks?.length && wizardFingerprint(entry.resourceLinks) !== generatedLinks;
  return !!((value as { used?: number } | undefined)?.used || entry?.hidden || entry?.notes?.length || manualLinks || entry?.uses?.some(use => use.used > 0));
}

/** Detached, repeatable prefill. Selected resources replace definitions; other manual edits stay protected. */
export function mergeWizardPrefill(original: ExportedCharacter, state: WizardState, values: PrefillValue[],
  overrideSections: readonly string[] = [], replacedFeats: ReadonlyMap<string, string> = new Map()) {
  const sheet = structuredClone(original);
  const nextState = structuredClone(state);
  if (sheet.creatorWizard) Object.assign(sheet.creatorWizard, readWizardBookkeeping(sheet.creatorWizard));
  forgetEmptyWizardValues(sheet);
  const releases = { ...sheet.creatorWizard?.releasedValues };
  const previous = Object.fromEntries((sheet.creatorWizard?.baseline ?? []).map(entry => [JSON.stringify(entry.path), entry]));
  const baseline = structuredClone(previous);
  const protectedKeys = new Set((sheet.creatorWizard?.protectedPaths ?? []).map(path => JSON.stringify(path)));
  const changes: PrefillChange[] = [];
  const matchNotices: string[] = [];
  const reused = new Set<string>();
  const defaults = emptyBasicCharacter();
  const enabled = (scope: string) => scope === 'resourceReminders' ? true : scope === 'sources'
    ? state.options['features'] !== false || state.options['spells'] !== false
    : state.options[scope] !== false;
  const resourceOwners = new Set(values.filter(entry => entry.path[0] === 'resources')
    .map(entry => (entry.value as { sourceId: string }).sourceId));
  const desired = new Map(values.filter(entry => enabled(entry.scope)
    || entry.path[0] === 'sources' && resourceOwners.has(entry.path[1])).map(entry => [JSON.stringify(entry.path), entry]));
  for (const [key, entry] of desired) {
    // Shared source definitions are owned by features/spells, never by an unrelated section.
    let current = readWizardValue(sheet, entry.path);
    if (emptyWizardValue(entry.path, current)) current = undefined;
    // A single release never authorizes adopting a different entry with a similar name.
    const released = !!releases[key] && wizardReleased(original, entry.path, current);
    delete releases[key];
    const sectionOverride = overrideSections.includes(entry.scope)
      || entry.path[0] === 'resources' && entry.scope === 'resourceReminders';
    const overrideManualEdits = released || sectionOverride;
    const matches = collisions(sheet, entry);
    const replacement = sectionOverride && current === undefined && matches.length === 1 ? matches[0] : undefined;
    if (replacement) current = replacement;
    const old = previous[key];
    // Compare definition-only fingerprints here; notes and trackers are preserved separately.
    const excludesAnnotations = ['features', 'spells', 'species'].includes(entry.path[0]);
    const manuallyChanged = old ? wizardFingerprint(current, excludesAnnotations) !== (old.editFingerprint ?? old.fingerprint)
      : current !== undefined && !same(current, readWizardValue(defaults, entry.path));
    // An explicit expertise pick upgrades an independent skill only while its grant exists.
    const manualSkill = entry.scope === 'proficiencies' && entry.path[2] === 'skills' && entry.value === 'EXPERTISE'
      && (current === 'PROFICIENT' && (manuallyChanged || protectedKeys.has(key))
        || current === 'EXPERTISE' && old?.manualSkill && !manuallyChanged);
    const restoreSkill = old?.manualSkill && entry.value === 'PROFICIENT' && current === 'EXPERTISE';
    if ((old?.locked && !released) || (!overrideManualEdits && !manualSkill && (protectedKeys.has(key) || manuallyChanged || matches.length > 0))
      || matches.length > (replacement ? 1 : 0)) {
      if (entry.path[0] === 'features' && matches.length && !current) {
        for (const match of matches) if (match.editorId) reused.add(match.editorId);
        const source = (matches[0] as FeatureEntryFull).featureSourceName;
        matchNotices.push(matches.length === 1
          ? 'Using existing ' + entry.label + (source ? ' from ' + source : '') + '.'
          : 'Found multiple copies of ' + entry.label + '. Check Species & Features. No copy was added.');
      }
      const keepReason: PrefillKeepReason = matches.length ? 'matching'
        : old && manuallyChanged ? 'edited'
        : protectedKeys.has(key) ? 'protected' : 'existing';
      protectedKeys.add(key); changes.push({ path: entry.path, label: entry.label, action: 'Keep', keepReason });
    } else {
      if (restoreSkill) protectedKeys.add(key);
      else protectedKeys.delete(key);
      let proposed = structuredClone(entry.value);
      if (current && typeof current === 'object' && proposed && typeof proposed === 'object') {
        const next = proposed as MutableObject; const existing = current as MutableObject;
        for (const counter of ['used', 'overrideFeet']) if (existing[counter] !== undefined) next[counter] = existing[counter];
        if (['features', 'spells', 'species'].includes(entry.path[0])) {
          const resetFeature = released && entry.path[0] === 'features';
          if (!resetFeature) next['resourceLinks'] = structuredClone(existing['resourceLinks']);
          if (existing['hidden'] !== undefined) next['hidden'] = existing['hidden'];
          if (!resetFeature) next['notes'] = structuredClone(existing['notes'] ?? []);
          const uses = existing['uses'];
          if (Array.isArray(uses) && uses.length) {
            // Generated limits may scale. Only carry spent counts when the definition is untouched.
            const fresh = next['uses'];
            if (resetFeature && Array.isArray(fresh)) {
              for (const [i,item] of fresh.entries()) {
                const prior = uses.find(u => u.tag === item.tag) ?? (uses.length === fresh.length ? uses[i] : undefined);
                if (prior) item.used = prior.used;
              }
            } else if (old?.fieldFingerprints?.['uses'] === wizardFingerprint(uses) && Array.isArray(fresh)
              && fresh.length === uses.length && fresh.every((item,i) => item.tag === uses[i].tag)) {
              fresh.forEach((item,i) => item.used = uses[i].used);
            } else next['uses'] = structuredClone(uses);
          }
        }
      }
      if (replacement) {
        const list = collection(sheet, entry.path)!.list;
        list.splice(list.indexOf(replacement), 1);
        // Adopting a portable feature must keep its separately authored bonus configuration.
        if (entry.path[0] === 'features' && replacement.editorId && sheet.abilityBonuses) {
          const oldId = `feature:${replacement.editorId}`, newId = `feature:${entry.path[1]}`;
          const bonuses = sheet.abilityBonuses;
          if (bonuses.choices[oldId] && !bonuses.choices[newId]) bonuses.choices[newId] = bonuses.choices[oldId];
          if (bonuses.custom[oldId] && !bonuses.custom[newId]) bonuses.custom[newId] = bonuses.custom[oldId];
          delete bonuses.choices[oldId]; delete bonuses.custom[oldId];
        }
        // Combat bookmarks must continue to resolve after adopting the wizard identity.
        for (const action of sheet.combatActions ?? []) if (replacement.editorId && action.linkedResource?.editorId === replacement.editorId) {
          action.linkedResource.editorId = entry.path[1];
        }
      }
      if (!same(current, proposed)) changes.push({ path: entry.path, label: entry.label, action: current === undefined ? 'Fill' : 'Update' });
      write(sheet, entry.path, proposed);
    }
    baseline[key] = createWizardBaseline({ path: [...entry.path], value: entry.value, scope: entry.scope, label: entry.label });
    if (entry.path[0] === 'features' && !released && old?.fieldFingerprints?.['resourceLinks']) {
      baseline[key].fieldFingerprints!['resourceLinks'] = old.fieldFingerprints['resourceLinks'];
    }
    if (entry.origins?.length) baseline[key].origins = entry.origins;
    if (old?.locked && !released) baseline[key].locked = true;
    if (manualSkill || (baseline[key].locked && old?.manualSkill)) baseline[key].manualSkill = true;
  }
  // Combining a reminder explicitly replaces it with the counter's definition and name.
  // A recorded counter or referenced pool remains separate to preserve play state.
  for (const entry of desired.values()) {
    if (entry.path[0] !== 'resources' || !entry.combinedResourceId || entry.combinedResourceId === entry.path[1]) continue;
    if (!sheet.resources?.some(resource => resource.id === entry.path[1])) continue;
    const reminder = sheet.resources.find(resource => resource.id === entry.combinedResourceId);
    if (!reminder || reminder.mode !== 'note' || reminder.used > 0
      || [...(sheet.features ?? []), ...(sheet.spells ?? [])].some(resource => resource.resourceLinks?.some(link => link.resourceId === reminder.id))) continue;
    sheet.resources = sheet.resources.filter(resource => resource.id !== reminder.id);
    const path = ['resources', reminder.id], key = JSON.stringify(path);
    delete baseline[key]; protectedKeys.delete(key);
    changes.push({path, label: reminder.name, action: 'Remove'});
  }
  // Remove untouched obsolete entries first; retain annotated entries and their sources.
  const obsolete = Object.entries(previous).filter(([key, entry]) => !desired.has(key) && enabled(entry.scope))
    .sort(([,a], [,b]) => removalOrder(a.path[0]) - removalOrder(b.path[0]));
  for (const [key, entry] of obsolete) {
    delete releases[key];
    const overrideManualEdits = overrideSections.includes(entry.scope);
    const path = JSON.parse(key) as string[]; const current = readWizardValue(sheet, path);
    if (!entry.locked && entry.manualSkill && current === 'EXPERTISE') {
      write(sheet, path, 'PROFICIENT');
      changes.push({ path, label: entry.label, action: 'Update' });
      delete baseline[key]; protectedKeys.delete(key);
      continue;
    }
    // A matched entry must survive this pass even when its old wizard path has expired.
    if (path[0] === 'features' && reused.has(path[1])) {
      delete baseline[key]; protectedKeys.delete(key);
      continue;
    }
    // Only obsolete, managed IDs reach this point. Manual links and still-used copies survive.
    const owner = path[0] === 'features' && replacedFeats.get(path[1]);
    const feature = current as FeatureEntryFull | undefined;
    if (owner && feature?.editorId && feature.featEntity) {
      clearReplacedFeat(sheet, feature, owner, nextState.answers);
      matchNotices.push('Applying removes ' + feature.name + ' and its notes, trackers and custom settings.');
      changes.push({ path, label: entry.label, action: 'Remove' });
      write(sheet, path, undefined);
      delete baseline[key]; protectedKeys.delete(key);
      continue;
    }
    const source = current as { name?: string } | undefined;
    const stillLinked = path[0] === 'resources'
      ? [...(sheet.features ?? []), ...(sheet.spells ?? [])].some(entry => entry.resourceLinks?.some(link => link.resourceId === path[1]))
      : path[0] === 'sources' && source?.name && (sheet.features?.some(feature => feature.featureSourceName === source.name)
        || sheet.spells?.some(spell => spell.castingSourceName === source.name) || sheet.character?.spellSlots?.[source.name]?.length || sheet.resources?.some(resource => resource.sourceId === path[1]));
    const annotated = hasAnnotations(current, entry.fieldFingerprints?.['resourceLinks']);
    if (current !== undefined && (entry.locked || annotated || stillLinked
      || !overrideManualEdits && (protectedKeys.has(key) || wizardStatus(entry, current, false) !== 'Matches wizard'))) {
      const keepReason: PrefillKeepReason = annotated ? 'annotations' : stillLinked ? 'linked'
        : wizardStatus(entry, current, false) !== 'Matches wizard' ? 'edited' : 'protected';
      delete baseline[key]; protectedKeys.delete(key); changes.push({ path, label: entry.label, action: 'Keep', keepReason });
    } else {
      if (current !== undefined) changes.push({ path, label: entry.label, action: 'Remove' });
      // Required basic values (such as Walk speed) return to their editor defaults.
      write(sheet, path, readWizardValue(defaults, path)); delete baseline[key]; protectedKeys.delete(key);
    }
  }
  for (const key of protectedKeys) if (!baseline[key]) protectedKeys.delete(key);
  delete nextState.options['resourceReminders'];
  delete nextState.releasedValues;
  sheet.creatorWizard = { ...nextState, ...(Object.keys(releases).length ? { releasedValues: releases } : {}), baseline: Object.values(baseline),
    protectedPaths: [...protectedKeys].map(key => JSON.parse(key) as string[]) };
  return { sheet, changes, matches: matchNotices };
}
