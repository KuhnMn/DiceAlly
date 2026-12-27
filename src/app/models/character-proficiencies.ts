import type { CharacterData, Proficiencies } from './character.model';
import { ABILITY_NAMES } from './character-references';

export function skillKey(name: string): string {
  return name.trim().toUpperCase().replace(/\s+/g, '_');
}

const saveKeys = new Map(Object.entries(ABILITY_NAMES).map(([key, name]) => [name.toUpperCase(), key.toUpperCase()] as const));

export function saveKey(name: string): string {
  const key = name.trim().toUpperCase();
  return saveKeys.get(key) ?? key;
}

export function skillProficiencyLevel(value: unknown) {
  const rank = typeof value === 'string' ? value.trim().toUpperCase() : value;
  if (rank === 'EXPERTISE' || rank === 2) return 'EXPERTISE' as const;
  if (rank === 'PROFICIENT' || rank === true || rank === 1) return 'PROFICIENT' as const;
  if (rank === 'HALF' || rank === 0.5) return 'HALF' as const;
  return 'NONE' as const;
}

function isUntrained(value: unknown): boolean {
  if (typeof value === 'string') return !value.trim() || value.trim().toUpperCase() === 'NONE';
  return value == null || value === false || value === 0;
}

// A canonical key wins over aliases regardless of the order in the imported JSON.
function normalizedKeys<T>(values: Record<string, T>, keyFor: (name: string) => string): Record<string, T> {
  const result: Record<string, T> = {};
  for (const [name, value] of Object.entries(values)) {
    const key = keyFor(name);
    if (name === key || !Object.hasOwn(result, key)) result[key] = value;
  }
  return result;
}

/** Normalize a detached character before wizard grants, persistence or export. */
export function normalizeProficiencies(character: CharacterData): void {
  const legacy = character as CharacterData & { savingThrows?: string[] };
  const saves = character.proficiencies?.savingThrows ?? legacy.savingThrows;
  if (saves != null) {
    // An explicitly empty current list also supersedes obsolete top-level grants.
    const proficiencies: Proficiencies = character.proficiencies ??= {};
    proficiencies.savingThrows = [...new Set(saves.map(saveKey))];
  }
  delete legacy.savingThrows;

  const prof = character.proficiencies;
  if (!prof) return;
  if (prof.skills) {
    const skills = normalizedKeys(prof.skills, skillKey);
    for (const [key, value] of Object.entries(skills)) {
      const level = skillProficiencyLevel(value);
      if (level !== 'NONE') skills[key] = level;
      // Keep unknown extension values. Only omit known untrained representations.
      else if (isUntrained(value)) delete skills[key];
    }
    if (Object.keys(skills).length) prof.skills = skills;
    else delete prof.skills;
  }
  if (prof.skillMiscBonuses) prof.skillMiscBonuses = normalizedKeys(prof.skillMiscBonuses, skillKey);
  if (prof.saveMiscBonuses) prof.saveMiscBonuses = normalizedKeys(prof.saveMiscBonuses, saveKey);
}
