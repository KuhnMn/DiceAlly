import { wizardFingerprint } from './wizard-fingerprint';

import type { WizardOrigin } from '../models/character.model';

export interface WizardBaselineEntry {
  origins?: WizardOrigin[];
  locked?: true;
  path: string[];
  scope: string;
  label: string;
  fingerprint: string;
  editFingerprint?: string;
  manualSkill?: true;
  fieldFingerprints?: Record<string, string>;
}

const emptyList = wizardFingerprint([]);
export function featureEdits(entry: WizardBaselineEntry, current: unknown) {
  if (entry.path[0] !== 'features' || !current || typeof current !== 'object') return [];
  const feature = current as Record<string,unknown>;
  return (['notes','uses','resourceLinks'] as const).filter(key => {
    const expected = entry.fieldFingerprints?.[key];
    // Older releases did not distinguish automatically attached links from manual ones.
    if (key === 'resourceLinks' && !expected) return false;
    return wizardFingerprint(feature[key] ?? []) !== (expected ?? emptyList);
  });
}

export function wizardStatus(entry: WizardBaselineEntry, current: unknown, protectedValue: boolean) {
  if (current === undefined) return 'Removed';
  if (entry.locked) return 'Locked';
  if (protectedValue) return 'Kept existing';
  if (featureEdits(entry,current).length) return 'Changed';
  const definition = ['features', 'spells', 'species'].includes(entry.path[0]);
  return wizardFingerprint(current, definition) === (entry.editFingerprint ?? entry.fingerprint)
    ? 'Matches wizard' : 'Changed';
}

export function createWizardBaseline(entry: {
  path: string[]; scope: string; label: string; value: unknown;
}): WizardBaselineEntry {
  const fingerprint = wizardFingerprint(entry.value);
  const editFingerprint = ['features', 'spells', 'species'].includes(entry.path[0])
    ? wizardFingerprint(entry.value, true) : fingerprint;
  return { path: entry.path, scope: entry.scope, label: entry.label, fingerprint,
    ...(entry.path[0] === 'resources' && entry.value && typeof entry.value === 'object' ? {
      fieldFingerprints: Object.fromEntries(Object.entries(entry.value).filter(([key]) => key !== 'used')
        .map(([key, value]) => [key, wizardFingerprint(value)])),
    } : {}),
    ...(entry.path[0] === 'features' ? {fieldFingerprints:Object.fromEntries(
      ['notes','uses','resourceLinks'].map(key => [key,wizardFingerprint((entry.value as Record<string,unknown>)?.[key] ?? [])])
    )} : {}),
    ...(entry.path[0] === 'species' && (entry.value as {uses?: unknown[]})?.uses?.length
      ? {fieldFingerprints:{uses:wizardFingerprint((entry.value as {uses: unknown[]}).uses)}} : {}),
    ...(editFingerprint !== fingerprint ? { editFingerprint } : {}) };
}

/**
 * RAW app/viewer imports have no wizard history and need no special conversion.
 * Only the current compact history format is supported.
 */
export function readWizardBookkeeping(value: {
  baseline?: unknown; protectedPaths?: unknown;
}): { baseline: WizardBaselineEntry[]; protectedPaths: string[][] } {
  if ('protectedKeys' in value) throw new Error('Unsupported wizard history format.');
  const readPath = (path: unknown): string[] => {
    if (!Array.isArray(path) || path.some(part => typeof part !== 'string')) throw new Error('Invalid wizard path.');
    return [...path];
  };
  if (value.baseline !== undefined && !Array.isArray(value.baseline)) throw new Error('Unsupported wizard history format.');
  const baseline = ((value.baseline ?? []) as WizardBaselineEntry[]).map(entry => {
    if (!entry || 'value' in entry || typeof entry.scope !== 'string' || typeof entry.label !== 'string'
      || !/^fnv128:[a-f0-9]{32}$/.test(entry.fingerprint)
      || (entry.editFingerprint !== undefined && !/^fnv128:[a-f0-9]{32}$/.test(entry.editFingerprint))
      || (entry.fieldFingerprints !== undefined && (!entry.fieldFingerprints || typeof entry.fieldFingerprints !== 'object'
        || Array.isArray(entry.fieldFingerprints) || Object.values(entry.fieldFingerprints).some(hash => typeof hash !== 'string' || !/^fnv128:[a-f0-9]{32}$/.test(hash))))) {
      throw new Error('Unsupported wizard history format. Import a RAW character or a current export.');
    }
    const origins = Array.isArray(entry.origins) ? entry.origins.filter(o => o && typeof o.id === 'string'
      && typeof o.label === 'string' && typeof o.kind === 'string') : [];
    return { ...(origins.length ? { origins } : {}), ...(entry.locked === true ? { locked: true as const } : {}),
      path: readPath(entry.path), scope: entry.scope, label: entry.label, fingerprint: entry.fingerprint,
      ...(entry.manualSkill === true && entry.path[0] === 'character' && entry.path[1] === 'proficiencies'
        && entry.path[2] === 'skills' && entry.path.length === 4 ? { manualSkill: true as const } : {}),
      ...(entry.fieldFingerprints ? { fieldFingerprints: { ...entry.fieldFingerprints } } : {}),
      ...(entry.editFingerprint ? { editFingerprint: entry.editFingerprint } : {}) };
  });
  const protectedPaths = value.protectedPaths ?? [];
  if (!Array.isArray(protectedPaths)) throw new Error('Invalid protected wizard paths.');
  return { baseline, protectedPaths: protectedPaths.map(readPath) };
}
