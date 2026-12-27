import type { ExportedCharacter, FeatureSource } from './character.model';
import { resolveUsesTotal, validateUsesTotal, type UsesTotal } from './uses-total';
export const RESOURCE_RECOVERY_OPTIONS = [
  { value: 'ON_DAWN', label: 'On Dawn' },
  { value: 'NONE', label: 'Manual' },
  { value: 'LONG_REST', label: 'Long Rest' },
  { value: 'SHORT_REST', label: 'Short Rest' },
  { value: 'SHORT_REST_ONE', label: 'One on Short Rest' },
] as const;
export interface SourceResource {
  id: string;
  sourceId: string;
  name: string;
  mode: 'counter' | 'note' | 'both';
  note: string;
  total: UsesTotal;
  used: number;
  recovery: string;
  features: boolean;
  spells: boolean;
  /** Legacy 1.2.0 field; ignored. Spells require explicit links. */
  casting?: boolean;
  defaultCost?: number;
}
export function resourcePlacement(source: FeatureSource | undefined): Pick<SourceResource, 'features' | 'spells'> {
  return { features: !!source?.isGeneralFeatureSource, spells: !!source?.isSpellcastingSource };
}
export interface ResourceCost {
  resourceId: string;
  /** Fixed cost, or the inclusive minimum for a variable link. */
  amount: number;
  amountMax?: number;
}
type CostLimits = Pick<ResourceCost, 'amount' | 'amountMax'>;
export function validResourceAmount(cost: CostLimits, amount: number): boolean {
  const max = cost.amountMax === undefined ? cost.amount : cost.amountMax;
  return Number.isSafeInteger(cost.amount) && cost.amount > 0 && Number.isSafeInteger(max)
    && Number.isSafeInteger(amount) && amount >= cost.amount && amount <= max;
}
export function resourceCostLabel(cost: CostLimits): string {
  return cost.amountMax !== undefined && cost.amountMax > cost.amount
    ? `${cost.amount}–${cost.amountMax}` : String(cost.amount);
}
export function resourceTotal(resource: SourceResource, sheet?: ExportedCharacter): number {
  return resolveUsesTotal(resource.total, sheet?.character);
}
export function remainingResource(resource: SourceResource, sheet?: ExportedCharacter): number {
  return Math.max(0, resourceTotal(resource, sheet) - resource.used);
}
export function resourceCosts(
  sheet: ExportedCharacter,
  links: ResourceCost[] = [],
): ResourceCost[] {
  const costs = [...links];
  return costs.filter(
    (cost, index) =>
      validResourceAmount(cost, cost.amount) &&
      costs.findIndex((entry) => entry.resourceId === cost.resourceId) === index &&
      sheet.resources?.some(
        (resource) => resource.id === cost.resourceId && resource.mode !== 'note',
      ),
  );
}
/** Validate against the latest document; exhaustion never partially spends a pool. */
export function spendResource(
  sheet: ExportedCharacter,
  cost: ResourceCost,
  amount = cost.amount,
): ExportedCharacter | null {
  const pool = sheet.resources?.find((resource) => resource.id === cost.resourceId);
  if (
    !pool ||
    pool.mode === 'note' ||
    !validResourceAmount(cost, amount) ||
    !Number.isSafeInteger(pool.used) ||
    pool.used < 0 ||
    !Number.isSafeInteger(resourceTotal(pool, sheet)) ||
    remainingResource(pool, sheet) < amount
  )
    return null;
  return {
    ...sheet,
    resources: sheet.resources!.map((resource) =>
      resource.id === pool.id ? { ...resource, used: resource.used + amount } : resource,
    ),
  };
}
export function recoverResources(sheet: ExportedCharacter, rest: 'short' | 'long'): void {
  for (const resource of sheet.resources ?? []) {
    if (resource.mode === 'note') continue;
    if (
      resource.recovery === 'SHORT_REST' ||
      (rest === 'long' && ['LONG_REST','SHORT_REST_ONE'].includes(resource.recovery))
    )
      resource.used = 0;
    else if (resource.recovery === 'SHORT_REST_ONE') resource.used = Math.max(0, resource.used - 1);
  }
}
export function validateResources(sheet: ExportedCharacter): void {
  const imports = sheet.creatorWizard?.resourceImports;
  if (imports !== undefined && (!imports || typeof imports !== 'object' || Array.isArray(imports)
    || Object.values(imports).some(setting => !setting || typeof setting !== 'object' || Array.isArray(setting)
      || typeof setting.enabled !== 'boolean' || setting.name !== undefined && typeof setting.name !== 'string'
      || setting.kind !== undefined && setting.kind !== 'counter' && setting.kind !== 'note'
      || setting.reminderId !== undefined && typeof setting.reminderId !== 'string'
      || setting.recovery !== undefined && !RESOURCE_RECOVERY_OPTIONS.some(option => option.value === setting.recovery))))
    throw new Error('Invalid resource import mapping.');
  if (sheet.resources !== undefined && !Array.isArray(sheet.resources))
    throw new Error('Invalid resources.');
  const ids = new Set<string>();
  for (const resource of sheet.resources ?? []) {
    validateUsesTotal(resource?.total);
    if (
      !resource ||
      typeof resource.id !== 'string' ||
      !resource.id ||
      ids.has(resource.id) ||
      typeof resource.sourceId !== 'string' ||
      typeof resource.name !== 'string' ||
      !resource.name.trim() ||
      !['counter', 'note', 'both'].includes(resource.mode) ||
      typeof resource.note !== 'string' ||
      !Number.isSafeInteger(resource.used) ||
      resource.used < 0 ||
      !RESOURCE_RECOVERY_OPTIONS.some(option => option.value === resource.recovery) ||
      ['features', 'spells'].some(
        (key) => typeof resource[key as 'features'] !== 'boolean',
      )
    )
      throw new Error('Invalid resource configuration.');
    ids.add(resource.id);
  }
  for (const entry of [...(sheet.features ?? []), ...(sheet.spells ?? [])]) {
    if (
      entry.resourceLinks !== undefined &&
      (!Array.isArray(entry.resourceLinks) ||
        entry.resourceLinks.some(
          (link) =>
            !link ||
            typeof link.resourceId !== 'string' ||
            !validResourceAmount(link, link.amount),
        ))
    )
      throw new Error('Invalid resource link.');
  }
}
