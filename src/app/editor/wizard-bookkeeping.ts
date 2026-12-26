import { wizardFingerprint } from './wizard-fingerprint';

import { childFields, childSlots, childStatus, hasChildren, wizardDecision } from './wizard-ownership';
import type { WizardChild, WizardChildren, WizardOrigin } from '../models/character.model';

export interface WizardBaselineEntry {
  children?: WizardChildren;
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

export function featureEdits(entry: WizardBaselineEntry, current: unknown) {
  if (!hasChildren(entry.path) || !current || typeof current !== 'object') return [];
  return childFields.filter(field => {
    const rows = ((current as Record<string,unknown>)[field] ?? []) as unknown[];
    const slots = childSlots(entry, field, rows);
    return rows.some((row, i) => childStatus(field, row, slots[i]) !== 'Matches wizard'
      || field === 'notes' && (row as {notes:string[]}).notes.some((line,j) =>
        childStatus('lines', line, slots[i]?.lines?.[j]) !== 'Matches wizard'));
  });
}

export function wizardStatus(entry: WizardBaselineEntry, current: unknown, protectedValue: boolean) {
  const status = wizardDecision(entry, current, protectedValue);
  return status === 'Matches wizard' && featureEdits(entry,current).length ? 'Changed' : status;
}

function readChildren(children: WizardChildren) {
  const result: WizardChildren = {};
  const digest = (value: string) => typeof value === 'string' && /^fnv128:[a-f0-9]{32}$/.test(value);
  function readSlots(slots: (WizardChild | null)[], groups: boolean): (WizardChild | null)[] {
    if (!Array.isArray(slots)) throw new Error('Invalid wizard children.');
    return slots.map(slot => {
      if (slot === null) return null;
      if (!slot || !digest(slot.key) || !digest(slot.fingerprint)) throw new Error('Invalid wizard child.');
      return { key: slot.key, fingerprint: slot.fingerprint,
        ...(slot.locked === true ? {locked:true as const} : {}),
        ...(digest(slot.released!) ? {released:slot.released} : {}),
        ...(groups && slot.lines ? {lines:readSlots(slot.lines, false)} : {}) };
    });
  }
  for (const field of childFields) if (children[field]) result[field] = readSlots(children[field]!, field === 'notes');
  return result;
}

export function createWizardBaseline(entry: {
  path: string[]; scope: string; label: string; value: unknown;
}): WizardBaselineEntry {
  const fingerprint = wizardFingerprint(entry.value);
  const editFingerprint = hasChildren(entry.path)
    ? wizardFingerprint(entry.value, true) : fingerprint;
  return { path: entry.path, scope: entry.scope, label: entry.label, fingerprint,
    ...(entry.path[0] === 'resources' && entry.value && typeof entry.value === 'object' ? {
      fieldFingerprints: Object.fromEntries(Object.entries(entry.value).filter(([key]) => key !== 'used')
        .map(([key, value]) => [key, wizardFingerprint(value)])),
    } : {}),
    ...(hasChildren(entry.path) ? {fieldFingerprints:Object.fromEntries(
      ['notes','uses','resourceLinks'].map(key => [key,wizardFingerprint((entry.value as Record<string,unknown>)?.[key] ?? [])])
    )} : {}),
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
      ...(entry.children ? { children: readChildren(entry.children) } : {}),
      ...(entry.fieldFingerprints ? { fieldFingerprints: { ...entry.fieldFingerprints } } : {}),
      ...(entry.editFingerprint ? { editFingerprint: entry.editFingerprint } : {}) };
  });
  const protectedPaths = value.protectedPaths ?? [];
  if (!Array.isArray(protectedPaths)) throw new Error('Invalid protected wizard paths.');
  return { baseline, protectedPaths: protectedPaths.map(readPath) };
}
