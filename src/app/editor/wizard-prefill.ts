import { clearRetiredEntry } from './wizard-integrity';
import { comparableWizardValue, wizardFingerprint } from './wizard-fingerprint';
import { ChildField, ChildPosition, locateChild, canApply, hasChildren, mergeChildren, wizardDecision } from './wizard-ownership';
import { WizardBaselineEntry, createWizardBaseline, featureEdits, readWizardBookkeeping } from './wizard-bookkeeping';
import { ExportedCharacter, FeatureEntryFull, SpellEntryFull, WizardOrigin } from '../models/character.model';
import { emptyBasicCharacter } from './basic-info';

export type WizardState = NonNullable<ExportedCharacter['creatorWizard']>;
export type WizardClass = WizardState['classes'][number];
export function linkedWizardFeature(history: WizardState | undefined, id: string) {
  return !!id && !!(history?.linkedFeatureIds?.includes(id) || history?.featChoices?.some(choice => choice.featureId === id));
}
export interface PrefillValue { origins?: WizardOrigin[]; repeatableFeat?: boolean; path: string[]; value: unknown; scope: string; label: string; origin?: string; combinedResourceId?: string; }
export type PrefillKeepReason = 'existing' | 'edited' | 'protected' | 'matching' | 'linked';
export interface PrefillChange { path: string[]; label: string; action: 'Fill' | 'Update' | 'Remove' | 'Keep'; keepReason?: PrefillKeepReason; removedCustomData?: ChildField[]; }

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
  if (history.linkedFeatureIds) {
    history.linkedFeatureIds = history.linkedFeatureIds.filter(id => present(['features', id]));
    if (!history.linkedFeatureIds.length) delete history.linkedFeatureIds;
  }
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

export function wizardReleased(sheet: ExportedCharacter, path: string[], current: unknown) {
  const hash = sheet.creatorWizard?.releasedValues?.[JSON.stringify(path)];
  return !!hash && hash === wizardFingerprint(current);
}

function emptyWizardState(): WizardState {
  return { revisionId: '', classes: [], answers: {}, options: {}, baseline: [], protectedPaths: [] };
}

export function toggleWizardRelease(sheet: ExportedCharacter, path: string[]) {
  const history = sheet.creatorWizard ??= emptyWizardState();
  const current = readWizardValue(sheet, path), key = JSON.stringify(path);
  const entry = history.baseline.find(row => JSON.stringify(row.path) === key);
  if (entry?.locked && !history.releasedValues?.[key]
      && wizardDecision({ ...entry, locked: undefined }, current, false) === 'Matches wizard') {
    delete entry.locked;
    history.protectedPaths = history.protectedPaths.filter(other => JSON.stringify(other) !== key);
    return;
  }
  if (!wizardReleased(sheet, path, current)) {
    (history.releasedValues ??= {})[key] = wizardFingerprint(current);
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
// The wizard seeds name, placement and recovery from the Creator. A manually changed
// limit or reminder needs handover unless the user actively reconfigured this mapping.
function applyResourceSettings(entry: PrefillValue, current: unknown, fields?: Record<string,string>) {
  if (entry.path[0] !== 'resources' || entry.scope !== 'resourceReminders' || !current) return false;
  const before = current as MutableObject, after = entry.value as MutableObject;
  return ['name','mode','recovery'].some(field => before[field] !== after[field])
    || !['total','note'].some(field => fields?.[field] && fields[field] !== wizardFingerprint(before[field]));
}

/** Detached, repeatable prefill. */
export function mergeWizardPrefill(original: ExportedCharacter, state: WizardState, values: PrefillValue[],
  overrideSections: readonly string[] = [], replacedFeats: ReadonlyMap<string, string> = new Map(),
  retired: ReadonlySet<string> = new Set(), pendingFeats: ReadonlySet<string> = new Set()) {
  const sheet = structuredClone(original);
  const nextState = structuredClone(state);
  if (sheet.creatorWizard) Object.assign(sheet.creatorWizard, readWizardBookkeeping(sheet.creatorWizard));
  forgetEmptyWizardValues(sheet);
  const releases = { ...sheet.creatorWizard?.releasedValues };
  const previous = Object.fromEntries((sheet.creatorWizard?.baseline ?? []).map(entry => [JSON.stringify(entry.path), entry]));
  const baseline = structuredClone(previous);
  const protectedKeys = new Set((sheet.creatorWizard?.protectedPaths ?? []).map(path => JSON.stringify(path)));
  const linkedFeatures = new Set(state.options['features'] === false ? sheet.creatorWizard?.linkedFeatureIds : []);
  const changes: PrefillChange[] = [];
  const matchNotices: string[] = [];
  const defaults = emptyBasicCharacter();
  const enabled = (scope: string) => scope === 'resourceReminders' ? true : scope === 'sources'
    ? state.options['features'] !== false || state.options['spells'] !== false
    : state.options[scope] !== false;
  const resourceOwners = new Set(values.filter(entry => entry.path[0] === 'resources')
    .map(entry => (entry.value as { sourceId: string }).sourceId));
  const desired = new Map(values.filter(entry => enabled(entry.scope)
    || entry.path[0] === 'sources' && resourceOwners.has(entry.path[1])).map(entry => [JSON.stringify(entry.path), entry]));
  const obsolete = Object.entries(previous).filter(([key, entry]) => !desired.has(key) && (enabled(entry.scope) || retired.has(key)))
    .sort(([,a], [,b]) => removalOrder(a.path[0]) - removalOrder(b.path[0]));
  const consumer = (entry: WizardBaselineEntry) => entry.path[0] === 'features' || entry.path[0] === 'spells';
  function retire(key: string, entry: WizardBaselineEntry, combined?: ReadonlySet<string>) {
    if (entry.path[0] === 'features' && pendingFeats.has(entry.path[1])) return;
    const path = entry.path, current = readWizardValue(sheet, path);
    const status = wizardDecision(entry, current, protectedKeys.has(key), wizardReleased(original, path, current));
    const combinedNote = path[0] === 'resources' && combined?.has(path[1]) && (current as {mode?: string})?.mode === 'note';
    const removable = canApply(status) || status !== 'Locked' && (combinedNote || overrideSections.includes(entry.scope));
    delete releases[key];
    if (status !== 'Locked' && entry.manualSkill && current === 'EXPERTISE') {
      write(sheet, path, 'PROFICIENT');
      changes.push({ path, label: entry.label, action: 'Update' });
      delete baseline[key]; protectedKeys.delete(key);
      return;
    }
    // Only obsolete, managed IDs reach this point. Manual links and still-used copies survive.
    const owner = path[0] === 'features' && replacedFeats.get(path[1]);
    const feature = current as FeatureEntryFull | undefined;
    const source = current as { name?: string } | undefined;
    const stillLinked = path[0] === 'resources'
      ? [...(sheet.features ?? []), ...(sheet.spells ?? [])].some(entry => entry.resourceLinks?.some(link => link.resourceId === path[1]))
      : path[0] === 'sources' && source?.name && (sheet.features?.some(feature => feature.featureSourceName === source.name)
        || sheet.spells?.some(spell => spell.castingSourceName === source.name) || sheet.character?.spellSlots?.[source.name]?.length || sheet.resources?.some(resource => resource.sourceId === path[1]));
    if (current !== undefined && (stillLinked || !removable)) {
      const keepReason: PrefillKeepReason = stillLinked ? 'linked' : status === 'Changed' ? 'edited' : 'protected';
      if (status !== 'Locked') {
        delete baseline[key];
        protectedKeys.delete(key);
      }
      changes.push({ path, label: entry.label, action: 'Keep', keepReason });
    } else {
      const removedCustomData = featureEdits(entry, current);
      if (current !== undefined) changes.push({ path, label: entry.label, action: 'Remove',
        ...(removedCustomData.length ? {removedCustomData} : {}) });
      if (owner && feature?.featEntity) {
        matchNotices.push('Applying removes ' + feature.name + ' and its notes, trackers and custom settings.');
      } else if (removedCustomData.length) {
        matchNotices.push('Removing ' + entry.label + ' also removes its custom notes, trackers and resource links.');
      }
      if (retired.has(key) && path[0] === 'resources' && nextState.resourceImports) delete nextState.resourceImports[path[1]];
      if (feature && hasChildren(path)) clearRetiredEntry(sheet, feature, path[0], owner || undefined, nextState.answers);
      // Required basic values (such as Walk speed) return to their editor defaults.
      write(sheet, path, readWizardValue(defaults, path)); delete baseline[key]; protectedKeys.delete(key);
    }
  }
  // Expiring grants cannot satisfy a new owner's pick, even when both use the same library key.
  for (const [key, entry] of obsolete) if (consumer(entry)) retire(key, entry);
  for (const [key, entry] of desired) {
    // Shared source definitions are owned by features/spells, never by an unrelated section.
    let current = readWizardValue(sheet, entry.path);
    if (emptyWizardValue(entry.path, current)) current = undefined;
    // A single release never authorizes adopting a different entry with a similar name.
    const released = !!releases[key] && wizardReleased(original, entry.path, current);
    delete releases[key];
    const sectionOverride = overrideSections.includes(entry.scope)
      || previous[key] && !protectedKeys.has(key) && applyResourceSettings(entry, current, previous[key].fieldFingerprints);
    const overrideManualEdits = released || sectionOverride;
    const matches = collisions(sheet, entry);
    const match = current === undefined && matches.length === 1 ? matches[0] : undefined;
    const matchLocked = match?.editorId && baseline[JSON.stringify([entry.path[0], match.editorId])]?.locked;
    const replacement = sectionOverride && !matchLocked ? match : undefined;
    if (replacement) current = replacement;
    const old = previous[key];
    const status = wizardDecision(old, current, protectedKeys.has(key), released);
    const manuallyChanged = old ? status === 'Changed'
      : current !== undefined && !same(current, readWizardValue(defaults, entry.path));
    const nextBaseline = createWizardBaseline({ path: [...entry.path], value: entry.value, scope: entry.scope, label: entry.label });
    // An explicit expertise pick upgrades an independent skill only while its grant exists.
    const manualSkill = entry.scope === 'proficiencies' && entry.path[2] === 'skills' && entry.value === 'EXPERTISE'
      && (current === 'PROFICIENT' && (manuallyChanged || protectedKeys.has(key))
        || current === 'EXPERTISE' && old?.manualSkill && !manuallyChanged);
    const restoreSkill = old?.manualSkill && entry.value === 'PROFICIENT' && current === 'EXPERTISE';
    if (status === 'Locked' || (!overrideManualEdits && !manualSkill && (status === 'Kept existing' || manuallyChanged))
      || matches.length > (replacement ? 1 : 0)) {
      if (entry.path[0] === 'features' && matches.length && !current) {
        // A unique manual match keeps its own ID, annotations and combat links.
        if (match?.editorId && !matchLocked) linkedFeatures.add(match.editorId);
        const source = (matches[0] as FeatureEntryFull).featureSourceName;
        matchNotices.push(matches.length === 1
          ? 'Using existing ' + entry.label + (source ? ' from ' + source : '') + '.'
          : 'Found multiple copies of ' + entry.label + '. Check Species & Features. No copy was added.');
      }
      const keepReason: PrefillKeepReason = matches.length ? 'matching'
        : old && manuallyChanged ? 'edited'
        : protectedKeys.has(key) ? 'protected' : 'existing';
      if (old?.children) nextBaseline.children = old.children;
      if (status !== 'Locked') protectedKeys.add(key);
      changes.push({ path: entry.path, label: entry.label, action: 'Keep', keepReason });
      if (entry.path[0] === 'features' && !current) continue;
    } else {
      if (restoreSkill) protectedKeys.add(key);
      else protectedKeys.delete(key);
      const proposed = structuredClone(entry.value);
      let removedCustomData: ChildField[] | undefined;
      if (current && typeof current === 'object' && proposed && typeof proposed === 'object') {
        const next = proposed as MutableObject; const existing = current as MutableObject;
        for (const counter of ['used', 'overrideFeet']) if (existing[counter] !== undefined) next[counter] = existing[counter];
      }
      if (hasChildren(entry.path)) {
        const existing = (current ?? {}) as MutableObject;
        const next = proposed as MutableObject;
        const prior = current as FeatureEntryFull | undefined;
        const changedIdentity = prior && prior.contentReference?.key !== (proposed as FeatureEntryFull).contentReference?.key;
        if (changedIdentity) clearRetiredEntry(sheet, prior, entry.path[0], undefined, nextState.answers);
        if (old && (changedIdentity || released)) removedCustomData = featureEdits(old, prior);
        if (changedIdentity && removedCustomData?.length) {
          matchNotices.push('Replacing ' + prior.name + ' removes its custom notes, trackers and resource links.');
        }
        if (!changedIdentity && existing['hidden'] !== undefined) next['hidden'] = existing['hidden'];
        nextBaseline.children = mergeChildren(next, changedIdentity ? {} : existing, changedIdentity ? undefined : old, released);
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
      if (!same(current, proposed)) changes.push({ path: entry.path, label: entry.label, action: current === undefined ? 'Fill' : 'Update',
        ...(removedCustomData?.length ? {removedCustomData} : {}) });
      write(sheet, entry.path, proposed);
    }
    baseline[key] = nextBaseline;
    if (entry.origins?.length) baseline[key].origins = entry.origins;
    if (old?.locked && !released) baseline[key].locked = true;
    if (manualSkill || (baseline[key].locked && old?.manualSkill)) baseline[key].manualSkill = true;
  }
  // Explicit combinations can retire a renamed note, never a locked or referenced one.
  const combined = new Set([...desired.values()].flatMap(entry =>
    entry.combinedResourceId && sheet.resources?.some(r => r.id === entry.path[1] && r.mode === 'both')
      ? [entry.combinedResourceId] : []));
  // Check remaining references only after the new consumers and their links are in place.
  for (const [key, entry] of obsolete) if (!consumer(entry)) retire(key, entry, combined);
  for (const key of protectedKeys) if (!baseline[key]) protectedKeys.delete(key);
  delete nextState.options['resourceReminders'];
  delete nextState.releasedValues;
  if (linkedFeatures.size) nextState.linkedFeatureIds = [...linkedFeatures];
  else delete nextState.linkedFeatureIds;
  sheet.creatorWizard = { ...nextState, ...(Object.keys(releases).length ? { releasedValues: releases } : {}), baseline: Object.values(baseline),
    protectedPaths: [...protectedKeys].map(key => JSON.parse(key) as string[]) };
  return { sheet, changes, matches: matchNotices };
}

/** Delete the corresponding compact slot before the editor splices the visible row. */
export function forgetChild(sheet: ExportedCharacter | undefined, path: string[], position: ChildPosition) {
  const history = sheet?.creatorWizard?.baseline.find(b => JSON.stringify(b.path) === JSON.stringify(path));
  if (!sheet || !history) return;
  const parent = readWizardValue(sheet, path);
  if (!parent) return;
  const child = locateChild(history, parent, position, true);
  child.slots?.splice(child.index, 1);
}
