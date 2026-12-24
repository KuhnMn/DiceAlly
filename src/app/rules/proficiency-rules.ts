import { sourceProficiencyGrants, ProficiencyPackages, ProficiencyPackage, ExplicitProficiencyChoice } from '../content/proficiency-grants';
import { matchesSourceBooks } from '../content/source-book-selection';
import { itemTypeCode } from '../content/item.model';
import { weaponProficiencyFilterLabel } from '../models/proficiency-labels';
import { LANGUAGE_NAMES, TOOL_NAMES } from '../content/generated/proficiency-names';
import { classDefinition } from '../content/class-adapter';
import { ContentRecord, entityKey } from '../content/content.model';
import { ContentClassSelection, ContentRulesIndex } from './feature-rules';
import { ProficiencyContribution, SKILL_ABILITIES } from './derived-stats';
type Kind = ProficiencyContribution['kind'];
export interface ProficiencySource { id: string; record: ContentRecord; parentChoice?: string }
export interface ProficiencyChoice { expertise?: boolean; kinds?: Map<string, Kind>; id: string; count: number; candidates: string[]; kind: ProficiencyContribution['kind']; ownerKey: string }
export interface ProficiencyPackageChoice { id: string; kind: ProficiencyContribution['kind']; ownerKey: string; options: { value: string; data: Record<string, unknown> }[] }
export type ProficiencyCatalogs = Partial<Record<ProficiencyContribution['kind'], Record<string, readonly string[]>>>;
export const CUSTOM_BACKGROUND_PROFICIENCY_OWNER = 'custom-background';
/** Generate an origin-tagged proficiency ledger; manual entries remain separate from generated grants. */
export function deriveProficiencyGrants(selections: ContentClassSelection[], index: ContentRulesIndex,
  answers: Readonly<Record<string, readonly string[]>> = {}, speciesKey?: string, manual: ProficiencyContribution[] = [], catalogs: ProficiencyCatalogs = {}, sourceBooks: readonly string[] = [], backgroundKey?: string, customBackgroundName?: string,
  features: readonly ProficiencySource[] = []) {
  const generated: (ProficiencyContribution & { choiceId?: string })[] = []; const choices: ProficiencyChoice[] = []; const packages: ProficiencyPackageChoice[] = []; const diagnostics: string[] = [];
  const ids = new Set<string>();
  const ownerKeys = new Map<string, string>();
  const parents = new Map<string, string>();
  const pendingExpertise: { data: ProficiencyPackage; origin: string; path: string }[] = [];
  // Structured tool choices refer to the installed playable tools, not description text.
  const tools = [...index.records.values()].filter(record => record.kind === 'item'
    && record.derivation?.operation !== 'item-group');
  const toolKeys = (type?: string) => tools.filter(record =>
    type ? itemTypeCode(record) === type
      : ['T', 'AT', 'GS', 'INS'].includes(itemTypeCode(record))).map(record => record.key);
  const toolCatalog: Record<string, string[]> = {
    any: toolKeys(),
    anyArtisansTool: toolKeys('AT'), anyGamingSet: toolKeys('GS'), anyMusicalInstrument: toolKeys('INS')
  };
  const add = (kind: ProficiencyContribution['kind'], target: string, origin: string, rank: 0.5 | 1 | 2 = 1, choiceId?: string) => {
    if (!target) { diagnostics.push('Empty proficiency target.'); return; }
    if (!generated.some(c => c.kind === kind && c.target === target && c.origin === origin && c.rank === rank)) generated.push({ kind, target, origin, rank, ...(choiceId ? { choiceId } : {}) });
  };
  const choice = (from: unknown, count: unknown, kind: ProficiencyContribution['kind'], origin: string, path: string, expertise = false, kinds?: Map<string, Kind>) => {
    if (!Array.isArray(from) || from.some(v => typeof v !== 'string' || !v) || !Number.isSafeInteger(count) || Number(count) < 1) {
      diagnostics.push(`Proficiency choice handler required: ${path}`); return;
    }
    if (!kinds && ((kind === 'skill' && from.some(v => !Object.hasOwn(SKILL_ABILITIES, v)))
      || (kind === 'save' && from.some(v => !['str', 'dex', 'con', 'int', 'wis', 'cha'].includes(v))))) {
      diagnostics.push(`Unsupported proficiency candidate: ${path}`); return;
    }
    const already = new Set(generated.filter(c => (kinds || c.kind === kind) && (expertise ? c.rank === 2 : c.origin === origin)).map(c => c.target));
    const candidates = [...new Set(from)].filter(target => !already.has(target)
      && ((kinds?.get(target) ?? kind) !== 'tool' || !index.records.has(target)
        || matchesSourceBooks(index.records.get(target)!.publication, sourceBooks))) as string[];
    if (Number(count) > candidates.length) { diagnostics.push(`Insufficient proficiency candidates: ${path}`); }
    const id = JSON.stringify(['proficiency-choice', origin, path]); choices.push({ id, count: Number(count), candidates, kind, expertise, kinds, ownerKey: ownerKeys.get(origin)! });
    const answer = Object.hasOwn(answers, id) ? answers[id] : [];
    if (!Array.isArray(answer) || answer.length !== count || new Set(answer).size !== count || answer.some(v => !candidates.includes(v))) {
      diagnostics.push(`Select ${count} valid proficiencies: ${path}`); return;
    }
    answer.forEach(v => add(kinds?.get(v) ?? kind, v, origin, expertise ? 2 : 1, id));
  };
  const parseName = (value: string, kind: ProficiencyContribution['kind'], origin: string): void => {
    const tag = /^\{@item ([^{}]+)\}$/.exec(value.trim());
    if (tag) {
      const [name, source] = tag[1].split('|');
      const baseKey = entityKey('baseitem', { name, source: source || 'DMG' });
      const itemKey = entityKey('item', { name, source: source || 'DMG' });
      const record = index.records.get(baseKey) ?? index.records.get(itemKey);
      if (!record || record.kind === 'itemGroup') { diagnostics.push(`Missing exact proficiency item: ${value}`); return; }
      add(kind, record.key, origin); return;
    }
    if (kind === 'tool' && /choose|choice|any|\{@/i.test(value)) { diagnostics.push(`Descriptive tool choice requires a handler: ${value}`); return; }
    add(kind, value, origin);
  };
  const poolFields = new Set(['any', 'anyStandard', 'anyExotic', 'anyRare', 'anyArtisansTool', 'anyGamingSet', 'anyMusicalInstrument']);
  const isPool = (field: string, kind: ProficiencyContribution['kind']) => poolFields.has(field) || (kind === 'language' && field === 'other');
  const pool = (kind: Kind, field: string) => catalogs[kind]?.[field]
    ?? (kind === 'skill' && field === 'any' ? Object.keys(SKILL_ABILITIES)
      : kind === 'tool' ? toolCatalog[field] : undefined);
  const mixedPools: Record<string, [Kind, string]> = {
    anySkill: ['skill', 'any'], anyTool: ['tool', 'any'], anyLanguage: ['language', 'any'],
    anyStandardLanguage: ['language', 'anyStandard'], anyRareLanguage: ['language', 'anyRare'],
    anyExoticLanguage: ['language', 'anyExotic'], anyArtisansTool: ['tool', 'anyArtisansTool'],
    anyMusicalInstrument: ['tool', 'anyMusicalInstrument'], anyGamingSet: ['tool', 'anyGamingSet'],
  };
  function mixedChoice(fields: string[], count: number, origin: string, path: string) {
    const kinds = new Map<string, Kind>();
    for (const field of fields) {
      const group = mixedPools[field];
      if (group) {
        const targets = pool(...group);
        if (!targets) { diagnostics.push('Configure ' + field + ' manually in Proficiencies & More.'); return; }
        for (const target of targets) kinds.set(target, group[0]);
      } else if (Object.hasOwn(SKILL_ABILITIES, field)) kinds.set(field, 'skill');
      else if (TOOL_NAMES.includes(field)) kinds.set(field, 'tool');
      else if (LANGUAGE_NAMES.includes(field)) kinds.set(field, 'language');
      else { diagnostics.push('Unsupported proficiency choice: ' + field); return; }
    }
    choice([...kinds.keys()], count, 'skill', origin, path, false, kinds);
  }
  function parseMixed(data: ProficiencyPackage, origin: string, path: string) {
    for (const [field, entry] of Object.entries(data)) {
      if (entry !== true) continue;
      if (Object.hasOwn(SKILL_ABILITIES, field)) add('skill', field, origin);
      else if (TOOL_NAMES.includes(field)) add('tool', field, origin);
      else if (LANGUAGE_NAMES.includes(field) && field !== 'other') add('language', field, origin);
      else diagnostics.push('Configure ' + field + ' manually in Proficiencies & More.');
    }
    for (const [field, entry] of Object.entries(data)) {
      if (typeof entry === 'number' && mixedPools[field]) {
        choice(pool(...mixedPools[field]), entry, mixedPools[field][0], origin, path + '.' + field);
      } else if (field === 'choose' && Array.isArray(entry)) {
        entry.forEach((selection, i) => {
          if ('from' in selection) mixedChoice(selection.from, selection.count ?? 1, origin, path + '.choose.' + i);
          else diagnostics.push('Configure filtered proficiencies manually in Proficiencies & More.');
        });
      }
    }
  }
  const parsePackage = (data: ProficiencyPackage, kind: ProficiencyContribution['kind'], origin: string, path: string): void => {
    if (path.startsWith('expertise[')) { pendingExpertise.push({ data, origin, path }); return; }
    if (path.startsWith('skillToolLanguageProficiencies[')) { parseMixed(data, origin, path); return; }
    // Fixed grants precede choices, independently of source property order.
    const entries = Object.entries(data).sort(([a], [b]) => Number(a === 'choose' || isPool(a, kind)) - Number(b === 'choose' || isPool(b, kind)));
    for (const [field, entry] of entries) {
      if (field === 'choose') {
        const selection = entry as ExplicitProficiencyChoice | { fromFilter: string; count?: number };
        if (!('from' in selection)) { diagnostics.push(`Proficiency choice handler required: ${path}`); continue; }
        const from = kind === 'tool' ? selection.from.flatMap(name => toolCatalog[name] ?? [name]) : selection.from;
        choice(from, selection.count ?? 1, kind, origin, path);
      } else if (field === 'all' && kind === 'weapon' && entry && typeof entry === 'object' && 'fromFilter' in entry && typeof entry.fromFilter === 'string') {
        add(kind, weaponProficiencyFilterLabel(entry.fromFilter) ?? `All weapons matching ${entry.fromFilter}`, origin);
      } else if (isPool(field, kind)) {
        const from = pool(kind, field);
        choice(from, entry === true ? 1 : entry, kind, origin, `${path}.${field}`);
      } else if (entry === true) add(kind, field, origin);
      else diagnostics.push(`Unsupported proficiency field: ${path}.${field}`);
    }
  };
  const parsePackages = (value: ProficiencyPackages | undefined, kind: ProficiencyContribution['kind'], origin: string, path: string): void => {
    if (value === undefined) return;
    if (value.length > 1 && ['skill', 'language', 'tool'].includes(kind)) {
      const id = JSON.stringify(['proficiency-package', origin, path]);
      const options = value.map((data, i) => ({ value: String(i), data: structuredClone(data) }));
      packages.push({ id, kind, options, ownerKey: ownerKeys.get(origin)! });
      const answer = Object.hasOwn(answers, id) ? answers[id] : [];
      if (!Array.isArray(answer) || answer.length !== 1 || !options.some(option => option.value === answer[0])) {
        diagnostics.push(`Select one proficiency package: ${path}`); return;
      }
      const selected = Number(answer[0]);
      parsePackage(value[selected], kind, origin, `${path}[${selected}]`); return;
    }
    value.forEach((data, i) => parsePackage(data, kind, origin, `${path}[${i}]`));
  };
  for (const [position, selection] of selections.entries()) {
    const record = index.records.get(selection.classKey);
    if (!selection.selectionId || ids.has(selection.selectionId) || !record || record.kind !== 'class'
      || !Number.isInteger(selection.level) || selection.level < 1 || selection.level > 20) { diagnostics.push('Invalid proficiency class selection.'); continue; }
    ids.add(selection.selectionId);
    const origin = JSON.stringify(['class-proficiency', index.sourceIdentity, selection.selectionId, record.key]);
    ownerKeys.set(origin, record.key);
    try {
      const definition = classDefinition(record);
      if (position === 0) definition.savingThrows.forEach(value => parseName(value, 'save', origin));
      const fields = position === 0 ? definition.proficiencies.starting : definition.proficiencies.multiclass;
      for (const [field, kind] of [['armor', 'armor'], ['weapons', 'weapon'], ['tools', 'tool'], ['skills', 'skill']] as const) {
        const path = `${position === 0 ? 'starting' : 'multiclass'}.${field}`;
        if (!fields) continue;
        // The schema distinguishes display wrappers from structured proficiency grants.
        if (field === 'armor') {
          if (fields.armorProficiencies !== undefined) parsePackages(fields.armorProficiencies, kind, origin, path);
          else for (const value of fields.armor ?? []) parseName(typeof value === 'string' ? value : value.proficiency, kind, origin);
        } else if (field === 'weapons') {
          if (fields.weaponProficiencies !== undefined) parsePackages(fields.weaponProficiencies, kind, origin, path);
          else for (const value of fields.weapons ?? []) {
            if (typeof value !== 'string' && value.optional) diagnostics.push(`Optional weapon proficiency requires a handler: ${path}`);
            else parseName(typeof value === 'string' ? value : value.proficiency, kind, origin);
          }
        } else if (field === 'tools') {
          if (fields.toolProficiencies !== undefined) parsePackages(fields.toolProficiencies, kind, origin, path);
          else fields.tools?.forEach(value => parseName(value, kind, origin));
        } else parsePackages(fields.skills, kind, origin, path);
      }
    } catch (error) { diagnostics.push(String(error)); }
  }
  function parseSource(record: ContentRecord, origin: string, parent?: string) {
    ownerKeys.set(origin, record.key);
    const start = choices.length, packageStart = packages.length;
    try {
      const grants = sourceProficiencyGrants(record);
      parsePackages(grants.skills, 'skill', origin, 'skillProficiencies');
      parsePackages(grants.languages, 'language', origin, 'languageProficiencies');
      parsePackages(grants.tools, 'tool', origin, 'toolProficiencies');
      parsePackages(grants.armor, 'armor', origin, 'armorProficiencies');
      parsePackages(grants.weapons, 'weapon', origin, 'weaponProficiencies');
      parsePackages(grants.saves, 'save', origin, 'savingThrowProficiencies');
      parsePackages(grants.mixed, 'skill', origin, 'skillToolLanguageProficiencies');
      parsePackages(grants.expertise, 'skill', origin, 'expertise');
    } catch (error) { diagnostics.push(record.name + ': ' + String(error)); }
    if (parent) {
      for (const item of [...choices.slice(start), ...packages.slice(packageStart)]) parents.set(item.id, parent);
      parents.set(origin, parent);
    }
  }
  if (speciesKey) {
    const species = index.records.get(speciesKey);
    if (!species || species.kind !== 'species') diagnostics.push('Missing materialized species proficiency source.');
    else parseSource(species, JSON.stringify(['species-proficiency', index.sourceIdentity, speciesKey]));
  }
  if (backgroundKey) {
    const background = index.records.get(backgroundKey);
    if (!background || background.kind !== 'background') diagnostics.push('Missing background proficiency source.');
    else parseSource(background, JSON.stringify(['background-proficiency', index.sourceIdentity, backgroundKey]));
  }
  if (!backgroundKey && customBackgroundName?.trim()) {
    const origin = JSON.stringify(['background-proficiency', CUSTOM_BACKGROUND_PROFICIENCY_OWNER]);
    ownerKeys.set(origin, CUSTOM_BACKGROUND_PROFICIENCY_OWNER);
    choice(Object.keys(SKILL_ABILITIES).sort(), 2, 'skill', origin, 'skillProficiencies');
  }
  for (const { id, record, parentChoice } of features) {
    parseSource(record, JSON.stringify(['feature-proficiency', index.sourceIdentity, id, record.key]), parentChoice);
  }
  // Two independent skill picks grant expertise. Fixed grants and manual ranks do not count.
  const pickedSkills = new Set<string>();
  for (const grant of generated) {
    if (grant.kind !== 'skill' || !grant.choiceId || grant.rank !== 1) continue;
    if (pickedSkills.has(grant.target)) grant.rank = 2;
    pickedSkills.add(grant.target);
  }
  // Resolve expertise last, so skills gained in this same draft are eligible.
  for (const { data, origin, path } of pendingExpertise) {
    for (const [field, value] of Object.entries(data)) {
      if (value === true && Object.hasOwn(SKILL_ABILITIES, field)) add('skill', field, origin, 2);
      else if (field === 'anyProficientSkill') {
        const eligible = [...generated, ...manual].filter(c => c.kind === 'skill' && c.rank === 1)
          .map(c => c.target).filter(skill => !manual.some(c => c.kind === 'skill' && c.target === skill && c.rank === 2));
        const start = choices.length;
        choice(eligible, value, 'skill', origin, path, true);
        const parent = parents.get(origin);
        if (parent && choices[start]) parents.set(choices[start].id, parent);
      } else diagnostics.push('Configure tool expertise manually in Proficiencies & More.');
    }
  }
  return {
    canAccept: diagnostics.length === 0, diagnostics, choices, packages, parents, owners: ownerKeys, manual: structuredClone(manual), generated,
    contributions: [...structuredClone(manual), ...generated]
  };
}
