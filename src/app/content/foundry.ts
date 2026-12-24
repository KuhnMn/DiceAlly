import { ContentRecord, entityKey, JsonObject, normalize, object, string } from './content.model';

export const supplements = {
  'class/foundry.json': ['class', 'subclass', 'classFeature', 'subclassFeature'],
  'foundry-feats.json': ['feat'],
  'foundry-optionalfeatures.json': ['optionalfeature'],
  'foundry-races.json': ['race', 'raceFeature']
};
export function rows(value: unknown): JsonObject[] {
  return Array.isArray(value) ? value.map(object).filter((v): v is JsonObject => !!v) : [];
}
const fields = ['skillProficiencies','toolProficiencies','languageProficiencies','savingThrowProficiencies',
  'weaponProficiencies','armorProficiencies','skillToolLanguageProficiencies','expertise','resources',
  'senses','resist','immune','conditionImmune','additionalSpells'];
const raceKey = (name: string, source: string) => entityKey('race', {name, source});

/** A supplement never creates a second library entry or replaces native grants. */
export class FoundryIndex {
  private entries = new Map<string, JsonObject | null>();
  private traits = new Map<string, Map<string, JsonObject | null>>();
  add(document: unknown, kinds: string[]) {
    for (const kind of kinds) for (const row of rows(object(document)?.[kind])) {
      if (!string(row['name']) || !string(row['source']) || row['isIgnored']) continue;
      let index = this.entries, key = entityKey(kind, row);
      if (kind === 'raceFeature') {
        const owner = raceKey(string(row['raceName']), string(row['raceSource']));
        index = this.traits.get(owner) ?? new Map();
        this.traits.set(owner, index);
        key = normalize(string(row['name']));
      }
      const { system, activities, effects, advancement, entryData, name } = row;
      index.set(key, index.has(key) ? null : { system, activities, effects, advancement, entryData, name });
    }
  }
  enrich(record: ContentRecord) {
    if (record.file.startsWith('homebrew/')) return;
    const species = record.kind === 'species';
    const base = string(record.data["raceName"]);
    const variant = base && record.name.endsWith(" " + base) ? base + " (" + record.name.slice(0,-base.length-1) + ")" : record.name;
    const key = species ? raceKey(variant,record.publication) : record.key;
    const supplement = this.entries.get(key);
    if (supplement) {
      record.foundry = supplement;
      const data = object(supplement['entryData']);
      for (const field of fields) if (record.data[field] === undefined && Array.isArray(data?.[field]))
        record.data[field] = data[field];
    }
    const traits = species && this.traits.get(key);
    if (traits) record.foundry = {...record.foundry, traits:[...traits.values()].filter(Boolean)};
  }
}
