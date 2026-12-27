import { ContentRecord, JsonObject, normalize, object, string } from './content.model';

export interface FoundryCast {
  uid: string;
  level?: number;
  dc?: number;
  activation?: string;
  cost?: number;
  pool?: 'itemUses' | 'activityUses' | 'spellSlots';
  maximum?: number;
  dawn?: boolean;
  formula?: string;
  scaleTo?: number;
  slotLevel?: number;
  condition?: string;
}

function integer(value: unknown): number | undefined {
  const number = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof number === 'number' && Number.isSafeInteger(number) && number >= 0 ? number : undefined;
}

// Only recognize a literal ceiling or a ceiling bounded by remaining charges.
function ceiling(value: unknown): number | undefined {
  const literal = integer(value);
  if (literal !== undefined) return literal;
  const match = /^min\((?:@item\.uses\.value,\s*(\d+)|(\d+),\s*@item\.uses\.value)\)$/.exec(string(value));
  return integer(match?.[1] ?? match?.[2]);
}

export function foundryCasts(activities: unknown): FoundryCast[] {
  if (!Array.isArray(activities)) return [];
  const casts: FoundryCast[] = [];
  for (const raw of activities) {
    const activity = object(raw);
    if (activity?.['type'] !== 'cast') continue;
    const spell = object(activity['spell']);
    const uid = /^@spell\[([^\[\]]+)\]$/i.exec(string(spell?.['uuid']))?.[1];
    if (!uid?.trim() || !uid.split('|')[0].trim()) continue;
    const cast: FoundryCast = { uid: normalize(uid) };
    const level = integer(spell?.['level']);
    if (level !== undefined && level <= 9) cast.level = level;
    const challenge = object(spell?.['challenge']);
    if (challenge?.['override'] === true && integer(challenge['save'])) cast.dc = Number(challenge['save']);
    const activation = string(object(activity['activation'])?.['type']);
    if (activation) cast.activation = activation;
    const consumption = object(activity['consumption']);
    const targets = consumption?.['targets'];
    if (targets !== undefined && (!Array.isArray(targets) || targets.length > 1)) continue;
    const target = object(targets?.[0]);
    if (target) {
      const type = target['type'];
      const cost = integer(target['value']);
      if (cost === undefined || (type !== 'itemUses' && type !== 'activityUses' && type !== 'spellSlots')) continue;
      if (type !== 'spellSlots' && target['target']) continue;
      cast.pool = type;
      cast.cost = cost;
      const scaling = object(consumption?.['scaling']);
      const mode = object(target['scaling'])?.['mode'];
      if (type === 'spellSlots') {
        const slot = integer(target['target']);
        if (cost !== 1 || !slot || slot > 9) continue;
        cast.slotLevel = slot;
        const special = object(object(activity['target'])?.['affects'])?.['special'];
        cast.condition = [activity['name'], special, activity['descriptionChat']].filter(v => typeof v === 'string').join(' · ');
      }
      if (scaling?.['allowed'] === true && ((type === 'itemUses' && mode === 'amount') || (type === 'spellSlots' && mode === 'level'))) {
        const max = ceiling(scaling['max']);
        if (max && max <= 9) cast.scaleTo = max;
      }
      const uses = object(activity['uses']);
      const recovery = uses?.['recovery'];
      if (type === 'activityUses') {
        const maximum = integer(uses?.['max']);
        if (maximum) cast.maximum = maximum;
        const rule = Array.isArray(recovery) && recovery.length === 1 ? object(recovery[0]) : undefined;
        if (rule?.['period'] === 'dawn') {
          if (rule['type'] === 'recoverAll') cast.dawn = true;
          if (rule['type'] === 'formula' && string(rule['formula'])) {
            cast.dawn = true;
            cast.formula = string(rule['formula']);
          }
        }
      }
    }
    casts.push(cast);
  }
  return casts;
}

/** Keep side data out of the schema-validated source payload. */
export function attachFoundryCasts(records: ContentRecord[], side: JsonObject) {
  for (const kind of ['item', 'baseitem', 'magicvariant']) {
    const values = side[kind];
    const byKey = new Map<string, FoundryCast[]>();
    const key = (name: string, source: string) => JSON.stringify([normalize(name), normalize(source)]);
    if (Array.isArray(values)) for (const value of values) {
      const entry = object(value);
      if (!entry) continue;
      const id = key(string(entry['name']), string(entry['source']));
      byKey.set(id, [...byKey.get(id) ?? [], ...foundryCasts(entry['activities'])]);
    }
    for (const record of records) {
      if (record.kind !== kind) continue;
      const casts = byKey.get(key(record.name, record.publication));
      if (casts?.length) record.foundryCasts = casts;
    }
  }
}

export function itemActivities(item: ContentRecord): FoundryCast[] {
  return [...item.foundryCasts ?? [], ...foundryCasts(item.data['foundryActivities'])];
}
