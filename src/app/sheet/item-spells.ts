import { ExportedCharacter, FeatureUses, InventoryItem, ItemSpellCast, SpellEntryFull } from '../models/character.model';
import { isItemEffectActive } from '../models/item-stat-bonuses';
import { featureUsesTotal } from '../models/uses-total';

function active(item: InventoryItem) {
  return !!item.editorId && (item.count ?? 1) > 0 && isItemEffectActive(item);
}

export const ITEM_SPELL_TARGET = 'spell-equipment:';

export function hasItemSpells(item: InventoryItem): boolean {
  return active(item) && !!item.entity?.attachedSpells?.some(ref => ref.spell && ref.casts?.length);
}

function tracker(item: InventoryItem, pool: string) {
  const matches = item.uses?.filter(use => use.itemPool === pool ||
    (pool === 'charges' && !use.itemPool && use.tag === 'Charges' && !use.userAdded));
  return matches?.length === 1 ? matches[0] : undefined;
}

/** Project active equipment without adding spellbook entries to the saved sheet. */
export function itemSpells(sheet: ExportedCharacter | null): SpellEntryFull[] {
  const items = sheet?.inventory?.filter(hasItemSpells) ?? [];
  const names = new Set(['ALL', ...sheet?.character?.featureSources?.map(source => source.name) ?? [],
    ...sheet?.spells?.map(spell => spell.castingSourceName) ?? []]);
  const counts = new Map<string, number>();
  return items.flatMap(item => {
    let ordinal = counts.get(item.name) ?? 0;
    let castingSourceName: string;
    do {
      ordinal++;
      castingSourceName = item.name + (ordinal > 1 ? ' #' + ordinal : '');
    } while (names.has(castingSourceName));
    counts.set(item.name, ordinal);
    names.add(castingSourceName);
    return (item.entity?.attachedSpells ?? []).flatMap(ref => {
      if (!ref.spell || !ref.casts?.length) return [];
      const uses = [...new Set(ref.casts.flatMap(cast => cast.pool ? tracker(item, cast.pool) ?? [] : []))];
      return [{
        editorId: 'item-' + encodeURIComponent(JSON.stringify([item.editorId, ref.name, ref.source])),
        name: ref.name, source: ref.source, castingSourceName, listType: 'PREPARED', hidden: item.hidden,
        entity: ref.spell, uses, itemGrant: { itemId: item.editorId!, casts: ref.casts, rechargeAmount: item.entity?.item.rechargeAmount },
      }];
    });
  });
}

export function itemBalance(sheet: ExportedCharacter, spell: SpellEntryFull, cast: ItemSpellCast) {
  const items = sheet.inventory?.filter(item => item.editorId === spell.itemGrant?.itemId);
  if (items?.length !== 1 || !active(items[0])) return;
  const item = items[0];
  const ref = item.entity?.attachedSpells?.find(entry => entry.name === spell.name && entry.source === spell.source);
  if (!ref?.casts?.some(current => JSON.stringify(current) === JSON.stringify(cast))) return;
  if (!cast.pool) return cast.cost === 0 || cast.mode === 'slot' ? { item, total: 0, remaining: 0, use: undefined } : undefined;
  const use = tracker(item, cast.pool);
  if (!use || !Number.isSafeInteger(use.used) || use.used < 0) return;
  const total = featureUsesTotal(use, sheet.character);
  if (!Number.isSafeInteger(total) || total < 0) return;
  return { item, total, remaining: Math.max(0, total - use.used), use };
}

export function itemCost(cast: ItemSpellCast, level: number) {
  return cast.cost + (cast.mode === 'charges' ? level - cast.level : 0);
}

export function spendItemCast(sheet: ExportedCharacter, spell: SpellEntryFull, cast: ItemSpellCast, level: number): ExportedCharacter | undefined {
  const balance = itemBalance(sheet, spell, cast);
  const cost = itemCost(cast, level);
  if (!balance || !Number.isSafeInteger(cost) || cost < 0 || cost > balance.remaining ||
    level < cast.level || level > 9 || (level !== cast.level && (!cast.scaleTo || cost > cast.scaleTo || cast.mode !== 'charges'))) return;
  if (!cost) return sheet;
  return updateInventoryUse(sheet, balance.use!, balance.use!.used + cost);
}

/** Replace the counter so every mounted tracker sees a new input, including sibling spells. */
export function updateInventoryUse(sheet: ExportedCharacter, counter: FeatureUses, used: number): ExportedCharacter {
  return { ...sheet, inventory: sheet.inventory!.map(item => !item.uses?.includes(counter) ? item : {
    ...item, uses: item.uses.map(use => use !== counter ? use : { ...use, used }),
  }) };
}
