import { ExportedCharacter } from '../models/character.model';
import { canonicalDocument } from '../rules/canonical-document';
import { DEFENSE_ABILITIES } from './basic-info';
import { uniqueSpellCount } from './spell-selection';

// Compare only on demand. No additional copy of the character is kept between openings.
export function creatorChanges(saved: string, draft: ExportedCharacter) {
  const before: ExportedCharacter = JSON.parse(saved);
  const a = before.character ?? {}, b = draft.character ?? {};
  const changes: { label: string; detail: string }[] = [];
  function value(label: string, from?: string | number, to?: string | number) {
    if (from !== to) changes.push({ label, detail: [from, to].map(v => v === '' ? '–' : v ?? '–').join(' → ') });
  }
  function section(label: string, from: unknown, to: unknown) {
    if (canonicalDocument(from ?? null) !== canonicalDocument(to ?? null)) changes.push({ label, detail: 'Edited' });
  }
  function list(label: string, from: unknown[] = [], to: unknown[] = [], countFrom = from.length, countTo = to.length) {
    if (countFrom === countTo) section(label, from, to);
    else value(label, countFrom, countTo);
  }

  value('Name', a.name, b.name);
  value('Level', a.level, b.level);
  value('Max HP', a.maxHp, b.maxHp);
  const ac = (c: typeof a) => c.calculateAC ? 'Automatic' : 'Manual ' + (c.armorClass ?? '–');
  value('Armor Class', ac(a), ac(b));
  for (const { key, label } of DEFENSE_ABILITIES) {
    const from = a.abilityScores?.[key], to = b.abilityScores?.[key];
    value(label, from, to);
    if (from === to && before.abilityBonuses?.enabled && draft.abilityBonuses?.enabled) {
      value(label + ' base', before.abilityBonuses.base[key], draft.abilityBonuses.base[key]);
    }
  }
  const settings = (sheet: ExportedCharacter) => {
    const bonuses = sheet.abilityBonuses;
    return bonuses && { enabled: bonuses.enabled, choices: bonuses.choices, custom: bonuses.custom };
  };
  section('Stat bonus settings', settings(before), settings(draft));
  section('Classes', before.classes ?? [], draft.classes ?? []);
  section('Background', before.background, draft.background);
  section('Hit dice', a.hitDice ?? [], b.hitDice ?? []);
  section('Movement', a.speeds, b.speeds);
  section('Resistances', a.resistances ?? [], b.resistances ?? []);
  section('Senses', a.senses ?? {}, b.senses ?? {});
  section('Portrait', before.portaitUrl, draft.portaitUrl);
  section('Proficiencies', a.proficiencies ?? {}, b.proficiencies ?? {});
  section('Advantage / disadvantage', a.advantageOn ?? [], b.advantageOn ?? []);
  section('Automatic save bonuses', !!a.calculateSavingThrowBonuses, !!b.calculateSavingThrowBonuses);
  section('Unarmored Defense', a.unarmoredDefense, b.unarmoredDefense);
  list('Sources', a.featureSources, b.featureSources);
  list('Resources', before.resources, draft.resources);
  section('Spell slots', a.spellSlots ?? {}, b.spellSlots ?? {});
  section('Species', before.species, draft.species);
  list('Features', before.features, draft.features);
  list('Spells', before.spells, draft.spells, uniqueSpellCount(before.spells), uniqueSpellCount(draft.spells));
  section('Concentration reminder', a.concentrationReminderEnabled, b.concentrationReminderEnabled);
  list('Items', before.inventory, draft.inventory);
  section('Currency', a.currency, b.currency);
  section('Inventory layout', before.inventoryLayout, draft.inventoryLayout);
  list('Creatures', before.monsters, draft.monsters);
  list('Objects', before.objects, draft.objects);
  section('Bastion', before.bastion, draft.bastion);
  list('Combat actions', before.combatActions, draft.combatActions);
  list('Notes', before.notes, draft.notes);
  section('Sheet settings', before.sheetSettings, draft.sheetSettings);
  return changes;
}
