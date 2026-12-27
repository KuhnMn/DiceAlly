import { AttachedSpellUsage } from '../content/attached-spells';
import { FoundryCast } from '../content/foundry-item-casts';
import { normalize } from '../content/content.model';
import { DisplayItem, FeatureUses, ItemSpellCast, SpellEntity } from '../models/character.model';

export function itemSpellCasts(spell: SpellEntity, usage: AttachedSpellUsage, activities: FoundryCast[], charges?: unknown): ItemSpellCast[] {
  const uid = normalize(spell.name + '|' + spell.source);
  const matches = activities.filter(a => a.uid === uid || (a.uid === normalize(spell.name) && normalize(spell.source) === 'phb'));
  const casts: ItemSpellCast[] = [];
  const { type, count } = usage;
  const applicable = matches.filter(a => !a.pool || (type === 'charges' && a.pool === 'itemUses' && a.cost === count)
    || (type === 'other' && a.pool !== 'spellSlots')
    || (['daily', 'limited', 'rest'].includes(type) && a.pool === 'activityUses' && a.cost === 1));
  const activity = applicable.length === 1 ? applicable[0] : undefined;
  const base = (a?: FoundryCast) => ({
    level: Math.max(spell.level, a?.level ?? spell.level),
    ...(a?.activation ? { activation: a.activation } : {}),
    ...(a?.dc ? { dc: a.dc } : {}),
  });
  if (type === 'will' || type === 'ritual') {
    casts.push({ ...base(activity), mode: type, cost: 0 });
  } else if (type === 'charges' || (type === 'other' && activity?.pool === 'itemUses')) {
    const cost = type === 'charges' ? count : activity?.cost;
    if (cost !== undefined && Number.isSafeInteger(cost)) casts.push({ ...base(activity), mode: 'charges', cost,
      ...(cost ? { pool: 'charges' } : {}), ...(cost && activity?.scaleTo ? { scaleTo: activity.scaleTo } : {}) });
  } else if (type === 'daily' || type === 'rest' || type === 'limited') {
    if (count && Number.isSafeInteger(count)) casts.push({ ...base(activity), mode: type, cost: 1, maximum: count,
      pool: JSON.stringify([type, count, usage.each ? uid : null]), dawn: type === 'daily' });
  } else if (type === 'other' && activity?.pool === 'activityUses' && activity.maximum && activity.cost && activity.dawn) {
    if (activity.maximum === charges && activities.filter(a => a.pool === 'activityUses').length === 1) {
      casts.push({ ...base(activity), mode: 'charges', cost: activity.cost, pool: 'charges' });
    } else {
      casts.push({ ...base(activity), mode: 'daily', cost: activity.cost, maximum: activity.maximum,
        pool: JSON.stringify(['activity', uid]), dawn: true, ...(activity.formula ? { formula: activity.formula } : {}) });
    }
  }
  for (const slot of matches.filter(a => a.pool === 'spellSlots' && a.slotLevel)) {
    casts.push({ ...base(slot), mode: 'slot', cost: 1, slotLevel: slot.slotLevel,
      ...(slot.scaleTo ? { scaleTo: slot.scaleTo } : {}), ...(slot.condition ? { condition: slot.condition } : {}) });
  }
  return casts;
}

export function itemSpellTrackers(entity: DisplayItem): FeatureUses[] {
  const pools = new Map<string, FeatureUses>();
  for (const spell of entity.attachedSpells ?? []) {
    for (const cast of spell.casts ?? []) {
      if (!cast.pool || !cast.maximum) continue;
      const previous = pools.get(cast.pool);
      if (previous) { previous.tag += ', ' + spell.name; continue; }
      const timing = cast.mode === 'daily' ? 'Daily' : cast.mode === 'rest' ? 'Rest' : 'Limited';
      pools.set(cast.pool, { itemPool: cast.pool, ...(cast.formula ? { dawnFormula: cast.formula } : {}), tag: timing + ' · ' + spell.name,
        total: { kind: 'fixed', value: cast.maximum }, used: 0, userAdded: false,
        freeUsesRegainCondition: cast.dawn ? 'ON_DAWN' : cast.mode === 'rest' ? 'SHORT_REST' : 'MANUAL' });
    }
  }
  return [...pools.values()];
}
