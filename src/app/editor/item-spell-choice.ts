import { ContentRecord } from '../content/content.model';
import { InventoryItem, ItemAttachedSpell } from '../models/character.model';
import { spellSnapshot } from './spell-selection';

export function hasItemSpellData(item: InventoryItem): boolean {
  return item.entity?.item.spellScrollLevel != null || !!item.entity?.attachedSpells?.length;
}

export function setItemSpell(item: InventoryItem, choice?: ItemAttachedSpell) {
  const entity = item.entity ?? { item: { name: item.name, source: item.source || 'Custom' } };
  const attachedSpells = (entity.attachedSpells ?? []).filter(ref => !ref.selectedByUser);
  if (choice && !attachedSpells.some(ref => ref.name === choice.name && ref.source === choice.source)) {
    attachedSpells.push(choice);
  }
  item.entity = { ...entity, attachedSpells };
}

export function itemSpellChoice(record: ContentRecord, charge: boolean): ItemAttachedSpell {
  const spell = spellSnapshot(record);
  const level = spell.level;
  return { selectedByUser: true, name: record.name, source: record.publication, spell,
    usageNotes: [charge ? '1 charge' : 'Track manually'],
    casts: [charge ? { mode: 'charges', pool: 'charges', cost: 1, level } : { mode: 'manual', cost: 0, level }] };
}
