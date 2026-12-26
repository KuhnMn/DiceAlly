import { ContentRecord } from '../content/content.model';
import { FeatureUses, InventoryItem, ItemAttachedSpell } from '../models/character.model';
import { newEditorId } from './editor-identity';
import { spellSnapshot } from './spell-selection';

export function linkItemSpell(item: InventoryItem, choice: ItemAttachedSpell) {
  const entity = item.entity ?? { item: { name: item.name, source: item.source || 'Custom' } };
  const attachedSpells = entity.attachedSpells ?? [];
  if (attachedSpells.some(ref => ref.name === choice.name && ref.source === choice.source)) return;
  item.entity = { ...entity, attachedSpells: [...attachedSpells, choice] };
}

export function unlinkItemSpell(item: InventoryItem, choice: ItemAttachedSpell) {
  if (!item.entity || !choice.selectedByUser) return;
  item.entity = { ...item.entity, attachedSpells: item.entity.attachedSpells?.filter(ref => ref !== choice) ?? [] };
}

export function setSpellTracker(choice: ItemAttachedSpell, tracker?: FeatureUses) {
  if (!choice.selectedByUser || !choice.spell) return;
  const level = choice.spell.level;
  if (!tracker) {
    choice.casts = [{ mode: 'manual', cost: 0, level }];
    choice.usageNotes = ['Track manually'];
    return;
  }
  // Names and positions can change. Share the existing item pool across all linked spells.
  const pool = tracker.itemPool ??= newEditorId();
  choice.casts = [{ mode: pool === 'charges' ? 'charges' : 'limited', pool, cost: 1, level }];
  choice.usageNotes = [pool === 'charges' ? '1 charge' : '1 use'];
}

export function itemSpellChoice(record: ContentRecord, tracker?: FeatureUses): ItemAttachedSpell {
  const choice: ItemAttachedSpell = { selectedByUser: true, name: record.name, source: record.publication,
    spell: spellSnapshot(record), usageNotes: [] };
  setSpellTracker(choice, tracker);
  return choice;
}
