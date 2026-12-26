import { wizardReleased } from './wizard-prefill';
import { FormulaContext, quantity, limit } from './foundry-values';
import { foundryCost } from './foundry-links';
import { classResourceTables, resourceCell } from '../compendium/class-resources';
import { ContentRecord, normalize, object } from '../content/content.model';
import { SourceEntry } from '../content/content-entries';
import { ExportedCharacter, FeatureSource } from '../models/character.model';
import { resourceCostLabel, resourcePlacement, SourceResource, validResourceAmount } from '../models/source-resources';
import { wizardEditorId } from './editor-identity';
import type { PrefillValue, WizardState } from './wizard-prefill';

export interface WizardResourceColumn {
  id: string; sourceId: string; owner: string; table: string; name: string;
  kind: 'counter' | 'note'; value: number | string;
  recovery?: 'SHORT_REST' | 'LONG_REST' | 'SHORT_REST_ONE' | 'NONE';
  reminderId?: string;
  featureKey?: string;
  ownerKey?: string;
  internalName?: string;
  total?: SourceResource['total'];
}
export type ResourceImportSetting = NonNullable<WizardState['resourceImports']>[string];

/** Only explicit spell-count headings describe capacity rather than spendable uses. */
function spellCountColumn(name: string): boolean {
  return /^(?:cantrips(?: known)?|spells known|known spells|prepared spells|spells prepared)$/i.test(name.trim());
}

/** Slots and per-level spell grants already have dedicated wizard handling. */
function excludedSpellColumn(name: string): boolean {
  return /^(?:(?:pact (?:magic )?)?spell slots?|(?:spell )?slot levels?|spell levels?|[1-9](?:st|nd|rd|th)(?:[- ]level)?(?: spell slots?)?|spells (?:learned|gained)(?: (?:at |each |per )?(?:this )?level)?)$/i.test(name.trim());
}

/** A complete numeric dice tag is explicit content; surrounding prose and formulas are not. */
function literalCell(raw: SourceEntry | undefined): number | string | undefined {
  if (typeof raw === 'number') return Number.isSafeInteger(raw) && raw >= 0 ? raw : undefined;
  if (raw && typeof raw === 'object' && raw.type === 'dice') {
    const text = resourceCell(raw);
    return typeof text === 'string' && text !== '—' ? text : undefined;
  }
  if (typeof raw === 'string') return /^\{@dice\s+((?:\d+)?d\d+(?:\s*[+-]\s*(?:(?:\d+)?d\d+|\d+))*)(?:\|[^{}]*)?\}$/i.exec(raw.trim())?.[1];
  return;
}

export function wizardResourceColumns(parent: ContentRecord, subclass: ContentRecord | null,
  identity: string, selectionId: string, level: number, parentId: string, subclassId: string): WizardResourceColumn[] {
  return classResourceTables(parent, subclass)
    // These tables have explicit schema provenance, unlike free-form source table columns.
    .filter(table => !table.spellSlots && !table.id.endsWith(':fixed') && !table.id.includes(':optional:'))
    .flatMap(table => (table.rows[level - 1] ?? []).flatMap((raw, column) => {
      const value = literalCell(raw);
      const name = table.labels[column]?.replace(/\{@\w+ ([^{}]*)\}/g, (tag: string, body: string) => {
        const [short, description] = body.split('|');
        return (/^\{@tip /i.test(tag) && description?.trim()) || short.trim();
      });
      if (value === undefined || !name || excludedSpellColumn(name)) return [];
      return [{ id: wizardEditorId('resource', identity, selectionId, table.id, String(column)),
        sourceId: table.subclass ? subclassId : parentId, ownerKey: table.subclass ? subclass?.key : parent.key, owner: table.owner, table: table.title,
        name, kind: typeof value === 'number' && !spellCountColumn(name) ? 'counter' as const : 'note' as const, value }];
    }));
}

/** Schema resourcesArray. A dicePool explicitly declares both pieces of one pool.
 * Only bounded arithmetic expressions with known context are accepted. */
export function declaredResourceColumns(record: ContentRecord, sourceId: string, context?: FormulaContext): WizardResourceColumn[] {
  const pools = record.data['resources'];
  if (!Array.isArray(pools)) return [];
  const columns: WizardResourceColumn[] = [];
  const integer = (raw: unknown) => quantity(raw,context);
  for (const raw of pools) {
    const pool = object(raw);
    const name = pool?.['name'];
    const count = integer(pool?.['count']);
    if (!pool || typeof name !== 'string' || !name.trim() || !count) continue;
    if (pool['type'] !== 'pointPool' && pool['type'] !== 'dicePool') continue;
    const id = wizardEditorId('pool', sourceId, record.key, name);
    if (columns.some(c => c.id === id)) continue;
    const counter: WizardResourceColumn = { id, sourceId, owner: record.name, table: record.publication,
      kind: 'counter', name, value: count, featureKey: record.key, total:limit(pool['count'],context), recovery: pool['recharge'] === 'restShort' ? 'SHORT_REST'
        : pool['recharge'] === 'restLong' ? 'LONG_REST' : pool['recharge'] == null ? undefined : 'NONE' };
    columns.push(counter);
    if (pool['type'] !== 'dicePool') continue;
    const number = integer(pool['number']), faces = integer(pool['faces']);
    if (!number || !faces) continue;
    counter.reminderId = wizardEditorId('pool-die', id);
    columns.push({ id: counter.reminderId, sourceId, owner: record.name, table: record.publication,
      name: /die$/i.test(name) ? name + ' Size' : name + ' die', value: number + 'd' + faces, kind: 'note' });
  }
  return columns;
}

export function resourceImportSetting(sheet: ExportedCharacter, state: WizardState, column: WizardResourceColumn): ResourceImportSetting {
  const existing = sheet.resources?.find(resource => resource.id === column.id);
  const attach = column.reminderId && !sheet.resources?.some(r => r.id === column.reminderId)
    && !state.resourceImports?.[column.reminderId] && (!existing || existing.mode === 'both');
  return { enabled: true, recovery: column.recovery, ...(attach ? { reminderId: column.reminderId } : {}),
    ...(existing ? { name: existing.name, recovery: existing.recovery,
      ...(typeof column.value === 'number' ? { kind: existing.mode === 'note' ? 'note' as const : 'counter' as const } : {}) } : {}),
    ...state.resourceImports?.[column.id] };
}

/** A dice expression is display text, never a valid numeric use limit. */
export function resourceImportKind(sheet: ExportedCharacter, state: WizardState, column: WizardResourceColumn): WizardResourceColumn['kind'] {
  return typeof column.value === 'number' ? resourceImportSetting(sheet, state, column).kind ?? column.kind : 'note';
}

/** Seed once per column when opening the wizard; later rebuilds must retain its drafts. */
export function seedResourceImports(sheet: ExportedCharacter, state: WizardState, columns: WizardResourceColumn[]): void {
  for (const column of columns) {
    const existing = sheet.resources?.find(resource => resource.id === column.id);
    if (existing) (state.resourceImports ??= {})[column.id] = {
      ...resourceImportSetting(sheet, state, column), name: existing.name, recovery: existing.recovery,
      ...(typeof column.value === 'number' ? { kind: existing.mode === 'note' ? 'note' as const : 'counter' as const } : {}),
    };
  }
}

export function resourceImportReminder(sheet: ExportedCharacter, state: WizardState, column: WizardResourceColumn, columns: WizardResourceColumn[]) {
  return resourceImportKind(sheet, state, column) === 'counter' ? columns.find(candidate => candidate.id !== column.id
    && candidate.id === resourceImportSetting(sheet, state, column).reminderId
    && resourceImportKind(sheet, state, candidate) === 'note' && candidate.sourceId === column.sourceId) : undefined;
}

export function resourceImportName(sheet: ExportedCharacter, state: WizardState, column: WizardResourceColumn, columns: WizardResourceColumn[]): string {
  const name = resourceImportSetting(sheet, state, column).name?.trim() || column.name;
  if (name !== column.name) return name;
  const reminder = resourceImportReminder(sheet, state, column, columns);
  const reminderName = reminder && resourceImportSetting(sheet, state, reminder).name?.trim();
  return reminder && reminderName && reminderName !== reminder.name ? reminderName : name;
}

/** Each association is selected explicitly; names never decide ownership, costs or recovery. */
export function wizardResourceValues(sheet: ExportedCharacter, state: WizardState, columns: WizardResourceColumn[],
  sources: readonly FeatureSource[] = sheet.character?.featureSources ?? []): PrefillValue[] {
  const selected = columns.filter(column => resourceImportSetting(sheet, state, column).enabled);
  const combined = new Set(selected.flatMap(column => {
    const reminder = resourceImportReminder(sheet, state, column, columns);
    return reminder ? [reminder.id] : [];
  }));
  return selected.filter(column => !combined.has(column.id)).map(column => {
    const setting = resourceImportSetting(sheet, state, column);
    const kind = resourceImportKind(sheet, state, column);
    const reminder = resourceImportReminder(sheet, state, column, columns);
    const existing = sheet.resources?.find(resource => resource.id === column.id);
    const previousReminder = sheet.resources?.find(resource => resource.id === reminder?.id);
    const placement = resourcePlacement(sources.find(source => source.editorId === column.sourceId));
    const resource: SourceResource = {
      id: column.id, sourceId: existing?.sourceId ?? column.sourceId, name: resourceImportName(sheet, state, column, columns),
      mode: kind === 'counter' ? reminder ? 'both' : 'counter' : 'note',
      note: String(reminder?.value ?? (kind === 'note' ? column.value : '')),
      total: kind === 'counter' && column.total ? column.total : { kind: 'fixed', value: kind === 'counter' ? Number(column.value) : 0 }, used: 0,
      recovery: setting.recovery ?? (kind === 'counter' ? 'LONG_REST' : 'NONE'),
      features: existing?.features ?? previousReminder?.features ?? placement.features,
      spells: existing?.spells ?? previousReminder?.spells ?? placement.spells,
    };
    return { path: ['resources', resource.id], origins: [{ id: column.id, label: column.owner, kind: 'Resource' }], scope: 'resourceReminders', label: `${column.owner}: ${resource.name}`, value: resource,
      combinedResourceId: reminder?.id };
  });
}

// Reuse existing table identities, including per-column choices and spent uses.
export function mergeDeclared(columns: WizardResourceColumn[], declared: WizardResourceColumn[]) {
  for (const pool of declared.filter(c => c.kind === 'counter')) {
    const owned = columns.filter(c => c.sourceId === pool.sourceId);
    const aliases = [pool.name];
    if (pool.name === 'Psionic Energy Die') aliases.push('Soulknife Energy Die');
    const counters = owned.filter(c => c.kind === 'counter' && aliases.some(n =>
      matchesResourceName(n,c.name) || c.name === n + ' Number' || c.name === n.replace(/Die$/, 'Dice')));
    if (counters.length > 1) continue;
    const counter = counters[0] ?? pool;
    counter.internalName = pool.name;
    if (!counters.length) columns.push(pool);
    else Object.assign(counter,{featureKey:pool.featureKey,recovery:pool.recovery,total:pool.total,value:pool.value});
    const die = declared.find(c => c.id === pool.reminderId);
    if (!die) continue;
    const sizes = owned.filter(c => c.kind === 'note' && aliases.some(n => c.name === n + ' Size' || c.name === n));
    if (sizes.length > 1) continue;
    if (!sizes.length) columns.push(die);
    counter.reminderId = sizes[0]?.id ?? die.id;
  }
}
export interface WizardConsumption {
  columns?: WizardResourceColumn[];
  featureId: string;
  record: ContentRecord;
}
export interface ResourceSuggestion {
  id: string;
  feature: string;
  featureKey: string;
  cost: string;
  source?: string;
  manual?: string;
  selected: boolean;
  options?: { id: string; label: string; selected: boolean }[];
}

function matchesResourceName(left: string, right: string): boolean {
  const a = normalize(left), b = normalize(right);
  return a === b || a + 's' === b || b + 's' === a;
}

/** Build proposed costs before the ownership merge. Reuse previously selected ambiguous mappings. */
export function suggestResourceLinks(draft: ExportedCharacter, consumers: WizardConsumption[],
  mappings: ReadonlyMap<string, readonly string[]>, original: ExportedCharacter): ResourceSuggestion[] {
  const suggestions: ResourceSuggestion[] = [];
  for (const { featureId, record, columns } of consumers) {
    const extra = foundryCost(record,columns?.some(c => c.featureKey === record.key));
    const raw = object(record.data['consumes']) ?? object(extra);
    if (!raw || typeof raw['name'] !== 'string' || !raw['name'].trim()) continue;
    const entry = draft.features?.find(item => item.editorId === featureId);
    if (!entry || entry.contentReference?.key !== record.key) continue;
    const current = original.features?.find(f => f.editorId === featureId);
    const prior = original.creatorWizard?.baseline.find(b => b.path[0] === 'features' && b.path[1] === featureId);
    if (prior?.locked && !wizardReleased(original, prior.path, current)) continue;
    const name = raw['name'].trim();
    const counters = (draft.resources ?? []).filter(pool => pool.mode !== 'note');
    const direct = extra?.key ? columns?.filter(c => c.featureKey === extra.key) : undefined;
    const internal = counters.filter(pool => columns?.some(c => c.id === pool.id && c.internalName
      && matchesResourceName(c.internalName,name)));
    const named = internal.length ? internal : counters.filter(pool => matchesResourceName(pool.name, name) ||
      columns?.some(c => c.id === pool.id && matchesResourceName(c.name,name)));
    const local = named.filter(pool => draft.character?.featureSources?.some(s =>
      s.editorId === pool.sourceId && s.name === entry.featureSourceName));
    const matches = direct?.length ? counters.filter(pool => direct.some(c => c.id === pool.id))
      : extra?.key ? [] : local.length === 1 ? local : named;
    const min = raw['amountMin'], max = raw['amountMax'];
    const fixed = raw['amount'] === undefined && min === undefined && max === undefined ? extra?.amount ?? 1 : raw['amount'];
    const item: ResourceSuggestion = { id: featureId, featureKey: record.key, feature: entry.name, cost: name, selected: false };
    const limits = typeof fixed === 'number' && min === undefined && max === undefined ? { amount: fixed }
      : fixed === undefined && typeof min === 'number' && typeof max === 'number'
        ? { amount: min, amountMax: max } : undefined;
    if (!limits || !validResourceAmount(limits, limits.amount)) {
      item.manual = 'No valid cost specified';
    } else {
      item.cost = resourceCostLabel(limits) + ' × ' + name;
      const source = (pool: SourceResource) => draft.character?.featureSources?.find(s => s.editorId === pool.sourceId)?.name;
      item.id = JSON.stringify([featureId, name, limits]);
      let selected = matches;
      if (matches.length === 1) {
        item.source = source(matches[0]);
      } else {
        item.manual = matches.length ? 'Multiple matching counters' : 'No matching counter';
        const previouslyLinked = counters.filter(pool => current?.resourceLinks?.some(link => link.resourceId === pool.id));
        const chosen = mappings.get(item.id) ?? (previouslyLinked.length ? previouslyLinked.map(pool => pool.id) : undefined);
        if (chosen) selected = counters.filter(pool => chosen.includes(pool.id));
        item.options = counters.map(pool => ({ id: pool.id, selected: selected.includes(pool),
          label: [pool.name, source(pool) || 'Unassigned', pool.total.kind === 'fixed' ? pool.total.value + ' uses' : undefined].filter(Boolean).join(' · ') }));
      }
      item.selected = selected.length > 0;
      if (item.selected) {
        entry.resourceLinks = selected.map(pool => ({ resourceId: pool.id, ...limits }));
        if (current?.resourceLinks?.length && !mappings.has(item.id)) {
          if (entry.resourceLinks.every(link => current.resourceLinks!.some(row => row.resourceId === link.resourceId))) continue;
        }
      }
    }
    suggestions.push(item);
  }
  return suggestions;
}
