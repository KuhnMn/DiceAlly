import { ExportedCharacter, FeatureUses } from '../models/character.model';

interface RestRow { label: string; delta: number }
export interface RestGroup { name?: string; rows: RestRow[] }

/** Build the text preview and the grouped report from the same actual changes. */
export function restReport(before: ExportedCharacter, after: ExportedCharacter) {
  const changes: string[] = [];
  const groups: RestGroup[] = [];
  const group = (name?: string) => {
    const rows: RestRow[] = [];
    return (label: string, delta: number, description = label) => {
      if (!delta) return;
      if (!rows.length) groups.push({ name, rows });
      rows.push({ label, delta });
      changes.push(description + ': ' + Math.abs(delta) + (delta > 0 ? ' restored' : ' cleared'));
    };
  };
  const recovered = (previous = 0, current = 0) => Math.max(0, previous - current);
  const resources = group();
  for (const resource of before.resources ?? []) {
    resources(resource.name, recovered(resource.used, after.resources?.find(entry => entry.id === resource.id)?.used));
  }

  const oldCharacter = before.character;
  const character = after.character;
  const health = group();
  health('HP', recovered(character?.currentHp, oldCharacter?.currentHp));
  health('Temporary HP', -recovered(oldCharacter?.tempHp, character?.tempHp));
  const dice = group('Hit Dice');
  if (Array.isArray(oldCharacter?.hitDice) && Array.isArray(character?.hitDice)) {
    const current = character.hitDice;
    oldCharacter.hitDice.forEach((die, index) =>
      dice(String(die.dieType), recovered(die.used, current[index]?.used), 'Hit dice (' + die.dieType + ')'));
  }
  for (const [source, slots] of Object.entries(oldCharacter?.spellSlots ?? {})) {
    const spellSlots = group(source);
    slots.forEach((slot, index) => spellSlots('Level ' + slot.level + ' slots',
      recovered(slot.used, character?.spellSlots?.[source]?.[index]?.used), source + ', level ' + slot.level + ' slots'));
  }

  // Group by entry, not by name. Two copies of an item can have independent uses.
  const uses = (name: string, oldUses: FeatureUses[] = [], newUses: FeatureUses[] = []) => {
    const add = group(name);
    oldUses.forEach((use, index) => add(use.tag?.trim() || 'Uses', recovered(use.used, newUses[index]?.used),
      name + (use.tag ? ' (' + use.tag + ')' : '') + ' uses'));
  };
  for (const category of ['features', 'spells', 'monsters', 'objects', 'inventory'] as const) {
    before[category]?.forEach((entry, index) => uses(entry.name || category, entry.uses,
      after[category]?.[index]?.uses));
  }
  if (before.species) uses(before.species.name || 'Species', before.species.uses, after.species?.uses);
  return { changes, groups };
}

export function summarizeRest(before: ExportedCharacter, after: ExportedCharacter): string[] {
  return restReport(before, after).changes;
}
