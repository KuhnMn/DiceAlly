import type { ExportedCharacter, FeatureUses } from '../models/character.model';

export function defaultDawnRecovery(use: FeatureUses, recharge?: number | string) {
  const recovery = use.itemPool === 'charges' || use.tag === 'Charges' ? recharge : use.dawnFormula;
  return typeof recovery === 'string' ? recovery.replace(/\{@dice ([^|}]+)[^}]*\}/g, '$1') : recovery;
}

export function dawnRecoveryText(use: FeatureUses, recharge?: number | string): string {
  return use.dawnRecoveryText ?? String(defaultDawnRecovery(use, recharge) ?? '');
}

export interface DawnRow {
  label: string;
  formula?: string;
  maximum: number;
  amount: number | null;
}
export interface DawnPreview { enabled: boolean; rows: DawnRow[] }

export function validDawn(preview?: DawnPreview): boolean {
  return !preview?.enabled || preview.rows.every(row => row.amount !== null && Number.isSafeInteger(row.amount)
    && row.amount >= 0);
}

/** Match preview and commit by stable sheet traversal. The rest dialog rejects edits while open. */
function counters(sheet: ExportedCharacter) {
  const counters: { row: DawnRow; counter: { used: number } }[] = [];
  function add(label: string, counter: { used: number }, condition?: string, recovery?: number | string, reminder?: string) {
    if (condition !== 'ON_DAWN' || !Number.isSafeInteger(counter.used) || counter.used <= 0) return;
    const formula = (reminder ?? recovery?.toString())?.trim() || undefined;
    const maximum = formula && typeof recovery === 'number' ? Math.min(counter.used, Math.max(0, recovery)) : counter.used;
    counters.push({ counter, row: { label, maximum, formula, amount: formula ? null : maximum } });
  }
  function uses(name: string, list?: FeatureUses[], recharge?: number | string) {
    for (const use of list ?? []) add(use.tag ? name + ' · ' + use.tag : name, use, use.freeUsesRegainCondition,
      defaultDawnRecovery(use, recharge), use.dawnRecoveryText);
  }
  const copies = new Map<string, number>();
  for (const item of sheet.inventory ?? []) {
    const ordinal = (copies.get(item.name) ?? 0) + 1;
    copies.set(item.name, ordinal);
    uses(item.name + (ordinal > 1 ? ' #' + ordinal : ''), item.uses, item.entity?.item.rechargeAmount);
  }
  for (const key of ['features', 'spells', 'monsters', 'objects'] as const) {
    for (const entry of sheet[key] ?? []) uses(entry.name || key, entry.uses);
  }
  uses(sheet.species?.name || 'Species', sheet.species?.uses);
  for (const resource of sheet.resources ?? []) if (resource.mode !== 'note') add(resource.name, resource, resource.recovery);
  for (const [source, slots] of Object.entries(sheet.character?.spellSlots ?? {})) {
    for (const slot of slots) add(source + ' · Level ' + slot.level, slot, slot.regainCondition);
  }
  return counters;
}

export function previewDawn(sheet: ExportedCharacter): DawnPreview {
  return { enabled: false, rows: counters(sheet).map(c => c.row) };
}

export function applyDawn(sheet: ExportedCharacter, preview?: DawnPreview) {
  if (!preview?.enabled || !validDawn(preview)) return;
  const current = counters(sheet);
  if (current.length !== preview.rows.length || current.some(({ row }, i) =>
    row.label !== preview.rows[i].label || row.maximum !== preview.rows[i].maximum || row.formula !== preview.rows[i].formula)) return;
  current.forEach(({ counter, row }, i) => counter.used -= Math.min(row.maximum, preview.rows[i].amount!));
}
