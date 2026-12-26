import type { WizardChild, WizardChildren } from '../models/character.model';
import { wizardFingerprint } from './wizard-fingerprint';

export const childFields = ['notes', 'uses', 'resourceLinks'] as const;
export type ChildField = keyof WizardChildren;
export function hasChildren(path: string[]) {
  return ['features', 'spells', 'species'].includes(path[0]);
}

/** One decision for display, updates and retirement. Only the owner's definition counts. */
export function wizardDecision(previous: { fingerprint: string; editFingerprint?: string; locked?: true; released?: string; path?: string[] } | undefined,
  current: unknown, protectedValue = false, released = false) {
  if (current === undefined) return 'Removed';
  if (released || previous?.released && previous.released === wizardFingerprint(current)) return 'Ready for Wizard';
  if (previous?.locked) return 'Locked';
  if (protectedValue) return 'Kept existing';
  if (!previous) return 'Manual';
  return wizardFingerprint(current, !!previous.path && hasChildren(previous.path)) === (previous.editFingerprint ?? previous.fingerprint)
    ? 'Matches wizard' : 'Changed';
}

export function canApply(status: ReturnType<typeof wizardDecision>) {
  return status === 'Matches wizard' || status === 'Removed' || status === 'Ready for Wizard';
}

type Field = ChildField | 'lines';
type Row = {tag?: string; resourceId?: string; used?: number; notes?: string[]; wizardChoiceHash?: string; userAdded?: boolean};
type History = {children?: WizardChildren; fieldFingerprints?: Record<string,string>};
type Slots = (WizardChild | null)[];

function definition(field: Field, item: unknown) {
  if (field !== 'notes') return item;
  const { notes, wizardChoiceHash, ...settings } = item as Row;
  return settings;
}

export function childStatus(field: Field, item: unknown, slot?: WizardChild | null) {
  return wizardDecision(slot ?? undefined, definition(field, item));
}

function keys(field: Field, rows: unknown[]) {
  const counts = new Map<string, number>();
  return rows.map(item => {
    const row = item as Row;
    const name = field === 'lines' ? String(item).split(':', 1)[0] : row.resourceId ?? row.tag ?? '';
    const n = counts.get(name) ?? 0;
    counts.set(name, n + 1);
    return wizardFingerprint([name, n]);
  });
}

function describe(field: Field, rows: unknown[]): WizardChild[] {
  return keys(field, rows).map((key, i) => ({
    key, fingerprint: wizardFingerprint(definition(field, rows[i])),
    ...(field === 'notes' ? { lines: describe('lines', (rows[i] as Row).notes ?? []) } : {}),
  }));
}

/** Old sheets only have a digest of a whole list. Never claim ambiguous user entries. */
export function childSlots(history: History | undefined, field: ChildField, rows: unknown[]): Slots {
  const saved = history?.children?.[field];
  if (saved) {
    // Choice groups carry a marker even when renamed. A replacement without it is a new group.
    const currentKeys = keys(field, rows);
    const choiceKey = wizardFingerprint(['Choices', 0]);
    return rows.map((item, index) => {
      const row = item as Row;
      const slot = saved[index];
      if (field === 'notes' && slot?.key === choiceKey && !row.wizardChoiceHash && row.tag !== 'Choices') return null;
      if (field === 'uses' && row.userAdded && !slot?.locked && slot?.key !== currentKeys[index]) return null;
      if (saved.length > rows.length && slot?.key !== currentKeys[index]) {
        return saved.find(s => s?.key === currentKeys[index]) ?? slot ?? null;
      }
      return slot ?? null;
    });
  }
  if (!history || history.children) return [];
  const expected = history.fieldFingerprints?.[field];
  if (expected === wizardFingerprint(rows)) return describe(field, rows);
  const slots = describe(field, rows);
  return rows.map((item, i) => {
    const row = item as Row;
    if (expected === wizardFingerprint([item]) || field === 'notes' && row.tag === 'Choices'
      && row.wizardChoiceHash === wizardFingerprint(row.notes)) return slots[i];
    return null;
  });
}

function mergeRows(field: Field, rows: unknown[], desired: unknown[], prior: Slots, reset: boolean, legacy: boolean) {
  const values: unknown[] = [], slots: Slots = [];
  const pending = new Map(describe(field, desired).map((slot, i) => [slot.key, {slot, item: desired[i]}]));
  const existingKeys = keys(field, rows);
  const append = (item: unknown, slot: WizardChild | null) => {
    values.push(item);
    slots.push(slot);
  };
  rows.forEach((item, i) => {
    const old = prior[i];
    const row = item as Row;
    const key = old?.key ?? existingKeys[i];
    const match = pending.get(key);
    // A user-added tracker or group can share a label with a grant. Resource IDs are unique.
    if (!old && !reset && field !== 'resourceLinks' && !(legacy && match && !row.userAdded
      && (field === 'uses' || row.wizardChoiceHash || wizardFingerprint(item) === wizardFingerprint(match.item)))) {
      append(item, null);
      return;
    }
    const status = childStatus(field, item, old);
    const keep = !reset && !canApply(status);
    if (!match) {
      if (keep) append(item, null);
      return;
    }
    pending.delete(key);
    const { slot } = match;
    const value = structuredClone(keep ? item : match.item);
    if (status === 'Locked' && !reset) slot.locked = true;
    if (field === 'uses' && row.used !== undefined) (value as Row).used = row.used;
    if (field === 'notes') {
      if (slot.locked) slot.lines = old?.lines;
      else {
        const lines = mergeRows('lines', row.notes ?? [], (match.item as Row).notes ?? [], old?.lines ?? [], reset, legacy);
        (value as Row).notes = lines.values as string[];
        slot.lines = lines.slots;
      }
    }
    append(value, slot);
  });
  for (const {item, slot} of pending.values()) {
    if (field === 'resourceLinks' && values.some(v => (v as Row).resourceId === (item as Row).resourceId)) continue;
    append(structuredClone(item), slot);
  }
  return {values, slots};
}

export function mergeChildren(target: Record<string,unknown>, current: Record<string,unknown>, history?: History, reset = false) {
  const children: WizardChildren = {};
  for (const field of childFields) {
    const rows = (current[field] ?? []) as unknown[];
    const desired = (target[field] ?? []) as unknown[];
    if (!rows.length && !desired.length) continue;
    const prior = childSlots(history, field, rows);
    const result = mergeRows(field, rows, desired, prior, reset, !history?.children);
    target[field] = result.values;
    children[field] = result.slots;
  }
  return children;
}

export function toggleChild(slot: WizardChild, field: Field, item: unknown) {
  const status = childStatus(field, item, slot);
  if (status === 'Matches wizard') slot.locked = true;
  else if (status === 'Locked') delete slot.locked;
  else if (status === 'Ready for Wizard') delete slot.released;
  else slot.released = wizardFingerprint(definition(field, item));
}

export interface ChildPosition { field: ChildField; index: number; line?: number }

export function locateChild(history: History | undefined, parent: unknown, pos: ChildPosition, persist = false) {
  const {field, index, line} = pos;
  const data = (parent ?? {}) as Record<string,unknown>;
  const rows = (data[field] ?? []) as Row[];
  if (persist && history && !history.children) {
    history.children = Object.fromEntries(childFields.map(name =>
      [name, childSlots(history, name, (data[name] ?? []) as unknown[])]));
  }
  const slots = persist && history?.children ? (history.children[field] ??= []) : childSlots(history, field, rows);
  const group = slots[index];
  return line === undefined ? {field, item: rows[index], slot: group, slots, index}
    : {field:'lines' as const, item:rows[index]?.notes?.[line], slot:group?.lines?.[line],
      slots:group?.lines, index:line, locked:group?.locked};
}
