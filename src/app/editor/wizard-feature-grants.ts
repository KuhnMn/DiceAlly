import { ContentRecord, object } from '../content/content.model';
import { SPECIES_SENSES } from '../content/species.model';
import { ProficiencySource } from '../rules/proficiency-rules';
import { isCompleteSelection } from '../rules/spell-choice';
import { capitalizeFirst } from '../text';
import type { WizardChoice } from './class-wizard-preview';
import { wizardEditorId } from './editor-identity';
import { FeatSlot, progressionGains } from './wizard-feats';
import type { PrefillValue, WizardState } from './wizard-prefill';

export function followSlots(parent: ProficiencySource, source: string, level: number, warnings: string[]) {
  const slots: (FeatSlot & { types?: string[] })[] = [];
  for (const field of ['featProgression', 'optionalfeatureProgression']) {
    const rows = parent.record.data[field];
    if (!Array.isArray(rows)) continue;
    const optional = field === 'optionalfeatureProgression';
    for (const [index, raw] of rows.entries()) {
      const row = object(raw);
      const name = row?.['name'], tags = row?.[optional ? 'featureType' : 'category'];
      if (typeof name !== 'string' || !Array.isArray(tags) || !tags.every(t => typeof t === 'string') || row?.['required']) {
        warnings.push(parent.record.name + ': check ' + field + ' manually.');
        continue;
      }
      for (const { at, n } of progressionGains(row?.['progression'], level, true)) {
        const id = 'follow:' + parent.id + ':' + wizardEditorId(field, name, String(index), String(at), String(n));
        const label = [parent.record.name, at ? 'Level ' + at : '', name + (n ? ' ' + (n + 1) : '')].filter(Boolean).join(' · ');
        slots.push({ id, label, source, level: at || undefined, categories: optional ? [] : tags, types: optional ? tags : undefined });
      }
    }
  }
  return slots;
}

export function featureTraits(sources: Iterable<ProficiencySource>, state: WizardState, values: PrefillValue[],
  choices: WizardChoice[], warnings: string[]) {
  const senses = new Map<string, { base: number; bonus: number; owners: Set<string> }>();
  for (const { id, record } of sources) {
    for (const field of ['immune','conditionImmune']) {
      const grants = record.data[field];
      if (!Array.isArray(grants)) continue;
      for (const item of grants) if (typeof item === 'string' && item.trim()) {
        const value = capitalizeFirst(item.trim()) + (field === 'immune' ? ' damage' : ' condition');
        values.push({scope:'features',label:value + ' immunity',origin:record.name,path:['immunities',value],value});
      }
    }
    const resist = record.data['resist'];
    for (const [index, item] of (Array.isArray(resist) ? resist : []).entries()) {
      let selected: string[];
      if (typeof item === 'string') selected = [item];
      else {
        const choose = object(object(item)?.['choose']);
        const from = choose?.['from'], count = choose?.['count'] ?? 1;
        if (!Array.isArray(from) || !from.every(v => typeof v === 'string' && v.trim())
          || typeof count !== 'number' || !Number.isInteger(count) || count < 1 || count > new Set(from).size) {
          warnings.push(record.name + ': check resistances manually.');
          continue;
        }
        const key = 'feature-resist:' + id + ':' + index;
        choices.push({ id: key, scope: 'features', ownerKey: record.key, count, label: record.name + ' · Resistance',
          candidates: [...new Set<string>(from)].map(value => ({ value, label: capitalizeFirst(value) })) });
        selected = state.answers[key] ?? [];
        if (!isCompleteSelection(selected, count, from)) continue;
      }
      for (const damage of selected) {
        const value = capitalizeFirst(damage.trim());
        if (value) values.push({ scope: 'features', label: value + ' resistance', origin: record.name, path: ['resistances', value], value });
      }
    }
    for (const field of ['senses', 'bonusSenses']) {
      const rows = record.data[field];
      if (!Array.isArray(rows)) continue;
      for (const row of rows) for (const sense of SPECIES_SENSES) {
        const range = object(row)?.[sense];
        if (typeof range !== 'number' || !Number.isFinite(range) || range <= 0) continue;
        const key = capitalizeFirst(sense);
        const entry = senses.get(key) ?? { base: 0, bonus: 0, owners: new Set<string>() };
        entry.owners.add(record.name);
        if (field === 'senses') entry.base = Math.max(entry.base, range);
        else entry.bonus += range;
        senses.set(key, entry);
      }
    }
  }
  // Rebuild from grants, never add a bonus to the previous sheet total.
  for (const [key, entry] of senses) {
    const path = ['character', 'senses', key];
    const species = state.options['species'] !== false && values.find(v => v.path.every((part, i) => part === path[i]) && v.path.length === path.length);
    const base = Math.max(entry.base, species && typeof species.value === 'number' ? species.value : 0);
    const origin = [...entry.owners].join(', ');
    if (base) values.push({ scope: 'features', label: key + ' sense', origin, path, value: base + entry.bonus });
    else warnings.push(origin + ': check ' + key + ' (+' + entry.bonus + ') manually. No base range found.');
  }
}
