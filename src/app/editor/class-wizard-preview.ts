import { recordsOfKind } from './wizard-catalog';
import { childSlots, childStatus } from './wizard-ownership';
import { rows as foundryRows } from '../content/foundry';
import { foundryUses, FormulaContext, quantity } from './foundry-values';
import { foundryCost, combatHint } from './foundry-links';
import { resolveUsesTotal } from '../models/uses-total';
import { describeGrants, groupWizardGrants, sharedFeatureId } from './wizard-origins';
import { retiredClassPaths } from './wizard-class-removal';
import { featureTraits, followSlots } from './wizard-feature-grants';
import { effectiveSpecies } from './wizard-integrity';
import { mergeDeclared, declaredResourceColumns, WizardConsumption, suggestResourceLinks, WizardResourceColumn, wizardResourceColumns, wizardResourceValues } from './wizard-resources';
import { matchesSourceBooks } from '../content/source-book-selection';
import { additionalSpells, SPELL_GRANT_LISTS } from '../content/additional-spells';
import { wizardSpellLists } from './wizard-spell-lists';
import { spellDefinition } from '../content/spell-adapter';
import { characterOption, characterOptionSourceData } from '../content/character-option-adapter';
import { castingMetadata, classDefinition } from '../content/class-adapter';
import { subclassMatchesClass, usesLegacySubclass } from '../content/class-compatibility';
import { updateSpeciesChoiceNotes } from './species-choice-notes';
import { capitalizeFirst } from '../text';
import { wizardEditorId } from './editor-identity';
import { ContentRecord, ImportRevision, normalize, object } from '../content/content.model';
import { AbilityScores, ExportedCharacter, WizardOrigin, FeatureEntryFull, FeatureSource, SpellEntryFull } from '../models/character.model';
import { ContentRulesIndex, deriveClassFeatures } from '../rules/feature-rules';
import { CasterProgression, deriveLevelRules } from '../rules/level-rules';
import { LANGUAGE_NAMES } from '../content/generated/proficiency-names';
import { CUSTOM_BACKGROUND_PROFICIENCY_OWNER, deriveProficiencyGrants, ProficiencySource } from '../rules/proficiency-rules';
import { deriveOptionalSlots } from '../rules/optional-progression';
import { deriveSpellGrants, SpellGrantOwner } from '../rules/spell-rules';
import { deriveSpecies } from '../rules/species-rules';
import { speciesDefinition } from '../content/species-adapter';
import { speciesSpeedEntries } from '../content/species-speed-projection';
import { sizeName } from '../size-names';
import { DEFENSE_ABILITIES } from './basic-info';
import { spellSnapshot } from './spell-selection';
import { PrefillValue, WizardState, mergeWizardPrefill, wizardReleased } from './wizard-prefill';
import { wizardLevelHp, contentReference, sourceAbilityFlags, speciesSnapshot, spellUseTrackers } from './editor-content-helpers';
import { isCompleteSelection } from '../rules/spell-choice';
import { createFeatureEntry } from './feature-selection';
import { applyWizardBonusEdits, WizardBonusEdit } from './wizard-ability-bonuses';
import { applyAbilityBonuses } from '../models/ability-score-bonuses';
import { classFeatSlots, FeatSlot, wizardFeatPicks } from './wizard-feats';
import { manualSkillRanks, proficiencyHints, proficiencyPath } from './wizard-proficiency-hints';
import { wizardBackgroundFeats } from './wizard-background-feats';

const casterLabels: Record<CasterProgression, string> = {
  none: '', full: 'Full caster', half: '1/2 caster', third: '1/3 caster',
  artificer: '1/2 caster', pact: 'Pact Magic',
};

interface CastingDetails {
  source: string;
  ability: string;
  progression: string;
  automatic: { source: string; count: number }[];
  extra: number;
}

export interface WizardChoice { featHint?: string; ownerKey?: string; scope?: 'features' | 'spells' | 'species' | 'proficiencies'; id: string; label: string; count: number; searchable?: boolean; candidates: { value: string; label: string; takenBy?: string; expertise?: boolean; suggested?: boolean; badge?: string }[]; }
export interface WizardHpContribution { label: string; level: number; constitutionModifier: number; extraHpPerLevel: number; rolls: number[]; total: number; }
export const WIZARD_SECTIONS = [
  { key: 'hp', label: 'Maximum HP' }, { key: 'dice', label: 'Hit Dice' },
  { key: 'proficiencies', label: 'Proficiencies' }, { key: 'features', label: 'Features' },
  { key: 'spells', label: 'Spells & Slots' }, { key: 'species', label: 'Species & Movement' },
];
/** Metadata such as a casting ability alone does not grant spells. */
function hasAdditionalSpells(record: ContentRecord): boolean {
  return additionalSpells(record)?.some(block => SPELL_GRANT_LISTS.some(key => block[key] !== undefined)) ?? false;
}

/** An explicit casting ability also declares a source, even without a spell list. */
function declaresSpellcasting(record: ContentRecord): boolean {
  return !!castingMetadata(record).ability || hasAdditionalSpells(record);
}

export function matchesSubclass(record: ContentRecord, classKey: string, records?: ReadonlyMap<string, ContentRecord>) {
  const parent = records?.get(classKey);
  return parent ? subclassMatchesClass(record, parent)
    : record.kind === 'subclass' && classDefinition(record).parent?.key === classKey;
}

/**
 * Build a detached proposal in four passes: classes/resources, features/species,
 * proficiency and spell choices, then merge with the sheet's manual edits.
 * Rules read structured imported data; they do not interpret description text.
 */
export function previewClassWizard(sheet: ExportedCharacter, state: WizardState, revision: ImportRevision,
  records: ReadonlyMap<string, ContentRecord>, sourceBooks: readonly string[] = [], overrideSections: readonly string[] = [],
  catalogVisible: (record: ContentRecord) => boolean = () => true,
  bonusEdits: ReadonlyMap<string, WizardBonusEdit> = new Map(), acceptedLinks: ReadonlyMap<string, readonly string[]> = new Map()) {
  // Re-adding the same class must not turn its existing entries into obsolete duplicates.
  const savedClasses = sheet.creatorWizard?.classes ?? [];
  const classes = state.classes.map(row => {
    const saved = savedClasses.find(old => old.classKey === row.classKey);
    if (!saved || saved.selectionId === row.selectionId || state.classes.some(other => other.selectionId === saved.selectionId)) return row;
    return { ...row, selectionId: saved.selectionId };
  });
  state = { ...state, classes };
  // Drop the former beta-only resume list from the draft, leaving the saved input intact.
  if ('pausedFeatBonuses' in state) delete state.pausedFeatBonuses;
  const build = (scores: AbilityScores | undefined) =>
    buildWizardProposal(sheet, state, revision, records, sourceBooks, overrideSections, catalogVisible, bonusEdits, scores, acceptedLinks);
  const current = sheet.character?.abilityScores;
  const proposal = build(current);
  // Only the merged sheet knows which features were kept, replaced or removed.
  // Recalculate dependent grants from the original draft, never from a previous prefill.
  const final = proposal.sheet.character?.abilityScores;
  const changed = DEFENSE_ABILITIES.some(({ key }) =>
    Math.floor((current?.[key] ?? 10) / 2) !== Math.floor((final?.[key] ?? 10) / 2));
  return changed ? build(final) : proposal;
}

function buildWizardProposal(sheet: ExportedCharacter, state: WizardState, revision: ImportRevision,
  records: ReadonlyMap<string, ContentRecord>, sourceBooks: readonly string[], overrideSections: readonly string[],
  catalogVisible: (record: ContentRecord) => boolean, bonusEdits: ReadonlyMap<string, WizardBonusEdit>,
  scores: AbilityScores | undefined, acceptedLinks: ReadonlyMap<string, readonly string[]>) {
  const notices: string[] = [];
  const speciesKey = effectiveSpecies(sheet, state, overrideSections.includes('species') || wizardReleased(sheet, ['species'], sheet.species), notices);
  state = { ...state, speciesKey };
  const index: ContentRulesIndex = { records, sourceIdentity: revision.sourceIdentity, revisionId: revision.id };
  const resourceColumns: WizardResourceColumn[] = [];
  const consumers: WizardConsumption[] = [];
  let values: PrefillValue[] = []; const choices: WizardChoice[] = []; const warnings: string[] = []; const errors: string[] = [];
  const put = (scope: string, label: string, path: string[], value: unknown, origin?: string, origins?: WizardOrigin[]) => values.push({ scope, label, path, value, origin, origins });
  const classes = state.classes.flatMap(c => {
    const record = records.get(c.classKey);
    return record ? [{ id: c.selectionId, label: record.name, kind: 'Class', level: c.level }] : [];
  });
  const features = deriveClassFeatures(state.classes, index, [], [], state.answers);
  errors.push(...features.diagnostics.map(issue => issue.message));
  choices.push(...features.choices.map(choice => ({ id: choice.id, ownerKey: choice.ownerKey, scope: 'features' as const,
    label: choice.label, count: choice.count, candidates: choice.candidates })));
  const sourceNames = new Map<string, string>();
  const castingDetails = new Map<string, CastingDetails>();
  const spellLevels = new Map<string, number>();
  const owners: { owner: SpellGrantOwner; label: string; source: string; spellbookSource?: string }[] = [];
  const spellbookSources = new Map<string, string>();
  const spells = new Map<string, SpellEntryFull>();
  const reference = (record: ContentRecord) => contentReference(record, revision);
  // Stable IDs let later wizard runs update their own entries without claiming manual ones.
  const source = (id: string, name: string, data: Partial<FeatureSource>, scope = 'sources') => {
    const existing = sheet.character?.featureSources?.find(entry => entry.editorId === id);
    const label = existing?.name || name;
    put(scope, `${label} source`, ['sources', id], { editorId: id, name: label, userAdded: false, ...data });
    return label;
  };
  // A granted spell can also appear on the imported list and in Prepared.
  // Show it once under its actual source, with the grant taking precedence.
  const spellGrants = new Map<string, WizardOrigin[]>();
  const spellOrigins = new Map<string, Map<string, 'grant' | 'list'>>();
  const addSpell = (record: ContentRecord, castingSourceName: string, listType = 'KNOWN', uses: SpellEntryFull['uses'] = [],
    origin: 'grant' | 'list' = 'grant', contributor?: WizardOrigin) => {
    const origins = spellOrigins.get(castingSourceName) ?? new Map<string, 'grant' | 'list'>();
    if (!origins.has(record.key) || origin === 'grant') origins.set(record.key, origin);
    spellOrigins.set(castingSourceName, origins);
    const id = wizardEditorId('spell', revision.sourceIdentity, castingSourceName, record.key, listType);
    const grants = spellGrants.get(id) ?? [];
    grants.push(contributor ?? { id: castingSourceName + origin, label: castingSourceName, kind: origin === 'list' ? 'Spell list' : 'Class' });
    spellGrants.set(id, grants);
    const entry = spells.get(id) ?? { editorId: id, name: record.name, source: record.publication,
      castingSourceName, listType, userAdded: false, entity: spellSnapshot(record), contentReference: reference(record), notes: [], uses: [] };
    entry.uses!.push(...uses.filter(use => !entry.uses!.some(old => old.tag === use.tag)));
    spells.set(id, entry);
  };
  const addOwner = (selectionId: string, record: ContentRecord, level: number, castingSource: string, fallback: string, maxSpellLevel: number) => {
    // A class, subclass, feature or species can independently define additionalSpells.
    // Register its ability/block choices now; resolve actual spell choices in pass 3.
    if (!hasAdditionalSpells(record)) return;
    const blocks = additionalSpells(record)!;
    const blockId = `blocks:${selectionId}:${record.key}`;
    let selectedBlocks: number[] | undefined;
    if (blocks.length > 1) {
      choices.push({ scope: 'spells', ownerKey: record.key, id: blockId, label: `${record.name}: spell options`, count: 1,
        candidates: blocks.map((block, position) => ({ value: String(position), label: block.name ?? `Option ${position + 1}` })) });
      selectedBlocks = (state.answers[blockId] ?? []).map(Number);
    }
    const abilityId = `ability:${selectionId}:${record.key}`;
    const abilityOptions = blocks.flatMap(block => typeof block.ability === 'object' ? block.ability.choose : []);
    if (abilityOptions.length) choices.push({ scope: 'spells', ownerKey: record.key, id: abilityId, label: `${record.name}: casting ability`, count: 1,
      candidates: [...new Set(abilityOptions)].map(value => ({ value, label: DEFENSE_ABILITIES.find(ability => ability.key.startsWith(value))?.label ?? value })) });
    const owner: SpellGrantOwner = { selectionId, ownerKey: record.key, level, maxSpellLevel,
      ability: (state.answers[abilityId]?.[0] ?? (castingMetadata(record).ability ?? fallback)) || undefined,
      ...(selectedBlocks ? { blocks: selectedBlocks } : {}) };
    owners.push({ owner, label: record.name, source: castingSource, spellbookSource: spellbookSources.get(selectionId) });
    const sourceValue = values.find(entry => entry.path[0] === 'sources' && (entry.value as FeatureSource).name === castingSource)?.value as FeatureSource | undefined;
    if (sourceValue) {
      sourceValue.isSpellcastingSource = true;
      const selected = selectedBlocks ?? blocks.map((_, position) => position);
      const castingAbilities = new Set([owner.ability, ...selected.map(position => typeof blocks[position]?.ability === 'string' ? blocks[position].ability : undefined)]);
      for (const ability of DEFENSE_ABILITIES) if (castingAbilities.has(ability.key.slice(0, 3))) {
        Object.assign(sourceValue, { [`uses${ability.label}`]: true });
      }
    }
  };
  // 1. Classes determine sources, HP, hit dice and available spell levels.
  let maxHp = 0;
  const hpErrors: string[] = [];
  const hpContributions: WizardHpContribution[] = [];
  const extraHpPerLevel = state.options['hp'] === false ? 0 : state.extraHpPerLevel ?? 0;
  if (!Number.isSafeInteger(extraHpPerLevel) || extraHpPerLevel < 0) hpErrors.push('Enter a whole number of extra HP per level, at least zero.');
  const conModifier = Math.floor(((scores?.constitution ?? 10) - 10) / 2);
  const normalCasters = features.classInputs.filter(entry => entry.caster !== 'none' && entry.caster !== 'pact');
  for (const [position, selection] of state.classes.entries()) {
    const parent = records.get(selection.classKey); if (!parent) continue;
    const subclass = selection.subclassKey ? records.get(selection.subclassKey) : undefined;
    const classInput = features.classInputs.find(entry => entry.selectionId === selection.selectionId); if (!classInput) continue;
    const castingRecord = castingMetadata(parent).progression || castingMetadata(parent).ability ? parent : subclass ?? parent;
    const castingAbility = castingMetadata(castingRecord).ability ?? '';
    const parentId = wizardEditorId('source', revision.sourceIdentity, selection.selectionId, parent.key);
    const parentName = source(parentId, `${parent.name} (${parent.publication})`, {
      isGeneralFeatureSource: true, isSpellcastingSource: (castingRecord === parent && classInput.caster !== 'none') || declaresSpellcasting(parent),
      useSpellbook: selection.useSpellbook ?? false, ...sourceAbilityFlags(parent),
    });
    sourceNames.set(`${selection.selectionId}:${parent.key}`, parentName);
    if (selection.useSpellbook) spellbookSources.set(selection.selectionId, parentName);
    let castingSource = parentName;
    if (subclass) {
      const name = source(wizardEditorId('source', revision.sourceIdentity, selection.selectionId, subclass.key),
        `${subclass.name} (${subclass.publication})`, { isGeneralFeatureSource: true,
          isSpellcastingSource: (castingRecord === subclass && classInput.caster !== 'none') || declaresSpellcasting(subclass),
          useSpellbook: castingRecord === subclass && (selection.useSpellbook ?? false), ...sourceAbilityFlags(subclass, castingAbility) });
      sourceNames.set(`${selection.selectionId}:${subclass.key}`, name);
      if (castingRecord === subclass) castingSource = name;
      if (castingRecord === subclass && selection.useSpellbook) spellbookSources.set(selection.selectionId, name);
    }
    castingDetails.set(selection.selectionId, { source: castingSource, ability: castingAbility.toUpperCase(),
      progression: casterLabels[classInput.caster], automatic: [], extra: 0 });
    const subclassId = subclass ? wizardEditorId('source', revision.sourceIdentity, selection.selectionId, subclass.key) : parentId;
    resourceColumns.push(...wizardResourceColumns(parent, subclass ?? null, revision.sourceIdentity,
      selection.selectionId, selection.level, parentId, subclassId));
    const singleLevel = deriveLevelRules({ classes: [classInput], constitution: 10, manualMaxHp: 0,
      applyHp: false, applyHitDice: false, manualPools: [] }, { currentHp: 0, annotations: {}, resources: {} });
    const maxSpellLevel = Math.max(0, ...singleLevel.pools.filter(pool => pool.kind === 'spell-slots').map(pool => pool.rank));
    spellLevels.set(selection.selectionId, maxSpellLevel);
    const rolls = Array.from({ length: selection.level }, (_, index) => {
      const setting = selection.hpLevels?.[index + 1];
      if (setting?.mode === 'custom') {
        if (Number.isSafeInteger(setting.value) && setting.value! >= 1 && setting.value! <= classInput.hitDie) return setting.value!;
        if (state.options['hp'] !== false) hpErrors.push(`Enter a custom HP roll between 1 and ${classInput.hitDie} for ${parent.name} level ${index + 1}.`);
      }
      const mode = setting?.mode ?? (position === 0 && index === 0 ? 'max' : state.hpMode ?? 'average');
      return wizardLevelHp(classInput.hitDie, mode);
    });
    const total = rolls.reduce((sum, roll) => sum + roll + conModifier + extraHpPerLevel, 0);
    maxHp += total;
    hpContributions.push({ label: `${parent.name} (${parent.publication})`, level: selection.level,
      constitutionModifier: conModifier, extraHpPerLevel, rolls, total });
    for (const owner of [parent, ...(subclass ? [subclass] : [])]) {
      if (owner.kind === 'subclass' && usesLegacySubclass(parent, owner) && selection.level < 3) continue;
      addOwner(selection.selectionId, owner, selection.level, sourceNames.get(`${selection.selectionId}:${owner.key}`)!, castingAbility, maxSpellLevel);
    }
    if (classInput.caster === 'none') continue;
    const automatic = maxSpellLevel > 0 ? wizardSpellLists(parent, subclass, selection.level, records) : [];
    const list = normalize(selection.spellList ?? '');
    if (!list && !automatic.length) continue;
    for (const record of recordsOfKind(records, 'spell')) {
      if (!matchesSourceBooks(record.publication, sourceBooks)) continue;
      const spell = spellDefinition(record);
      if (spell.level > maxSpellLevel) continue;
      if (!catalogVisible(record) && !sheet.spells?.some(spell => spell.castingSourceName === castingSource
        && (spell.contentReference?.key === record.key || !spell.contentReference && spell.name === record.name && spell.source === record.publication))) continue;
      if (automatic.some(matches => matches(record, spell))) addSpell(record, castingSource);
      else if (list && [...spell.memberships.fromClassList, ...spell.memberships.fromClassListVariant]
        .some(entry => normalize(entry.name) === list)) addSpell(record, castingSource, 'KNOWN', [], 'list');
    }
  }
  if (!errors.length) {
    const levels = deriveLevelRules({ classes: features.classInputs, constitution: 10, manualMaxHp: 0,
      applyHp: false, applyHitDice: true, manualPools: [] }, { currentHp: 0, annotations: {}, resources: {} });
    put('level', 'Character level', ['character', 'level'], levels.totalLevel);
    if (state.options['hp'] !== false && !Number.isSafeInteger(maxHp)) hpErrors.push('Check the HP total before applying.');
    put('hp', 'Maximum HP', ['character', 'maxHp'], Math.max(0, maxHp));
    if (state.options['hp'] !== false && maxHp < 0) warnings.push('This Constitution score gives a negative HP calculation; the proposal uses zero. Set your intended HP manually.');
    let sharedSource = '';
    if (normalCasters.length > 1) sharedSource = source(wizardEditorId('shared-source', revision.sourceIdentity), 'Shared Spellcasting', { isSpellcastingSource: true });
    for (const pool of levels.pools) {
      const contributors = classes.filter(c => pool.origins.includes(c.id));
      if (pool.kind === 'hit-dice') put('dice', `d${pool.rank} hit dice`, ['dice', `d${pool.rank}`], { dieType: `d${pool.rank}`, total: pool.total, used: 0, userAdded: false }, undefined, contributors);
      else {
        const origin = state.classes.find(selection => pool.origins.includes(selection.selectionId))!;
        const parent = records.get(origin.classKey)!;
        const owner = castingMetadata(parent).progression || !origin.subclassKey ? parent : records.get(origin.subclassKey)!;
        const name = pool.regain === 'LONG_REST' && sharedSource ? sharedSource : sourceNames.get(`${origin.selectionId}:${owner.key}`)!;
        put('spells', `${name}: level ${pool.rank} slots`, ['slots', name, String(pool.rank)], { level: pool.rank, total: pool.total, used: 0, regainCondition: pool.regain, userAdded: false }, undefined, contributors);
      }
    }
  }
  // 2. Copy feature/species snapshots and register any spell definitions they own.
  const proficiencySources = new Map<string, ProficiencySource>();
  const contexts = new Map<string, FormulaContext>();
  const character = {...sheet.character, abilityScores:scores, level:state.classes.reduce((n,c) => n+c.level,0)};
  const pb = resolveUsesTotal({kind:'proficiency-bonus',multiplier:1},character);
  for (const instance of features.instances) {
    const record = instance.snapshot; const grant = instance.grants[0];
    const sourceName = sourceNames.get(`${grant.selectionId}:${grant.ownerKey}`)!;
    const id = sharedFeatureId(sheet, record.key, wizardEditorId('feature', revision.sourceIdentity, grant.selectionId, record.key));
    const ownerId = wizardEditorId('source', revision.sourceIdentity, grant.selectionId, grant.ownerKey);
    const row = state.classes.find(c => c.selectionId === grant.selectionId)!;
    const context = {level:row.level, pb, character, parent:records.get(row.classKey),
      subclass:row.subclassKey ? records.get(row.subclassKey) : undefined};
    contexts.set(id,context);
    mergeDeclared(resourceColumns, declaredResourceColumns(records.get(record.key) ?? record, ownerId, context));
    const feature = createFeatureEntry(record, revision, {
      editorId: id, sourceName, userAdded: false,
    });
    if (grant.level !== undefined && feature.featureEntity) {
      feature.acquiredAtLevel = grant.level;
      feature.featureEntity.level = grant.level;
    }
    proficiencySources.set(id, { id, record });
    put('features', record.name, ['features', id], feature, undefined, instance.grants.map(g => ({
      id: g.id, label: records.get(g.ownerKey)?.name ?? sourceName, kind: g.role, level: g.level
    })));
    const selection = state.classes.find(entry => entry.selectionId === grant.selectionId)!;
    addOwner(grant.selectionId, record, selection.level, sourceName,
      castingMetadata(records.get(selection.classKey)).ability ?? '', spellLevels.get(grant.selectionId) ?? 0);
  }
  const optional = deriveOptionalSlots(state.classes, index, state.answers);
  if (state.options['features'] !== false) warnings.push(...optional.diagnostics);
  for (const slot of optional.slots) {
    const owner = records.get(slot.ownerKey)!;
    const candidates = recordsOfKind(records, 'optionalfeature').filter(record => characterOption(record).featureTypes.some(type => slot.featureTypes.includes(type))
      && matchesSourceBooks(record.publication, sourceBooks)
      && (catalogVisible(record) || slot.selectedKeys.includes(record.key)));
    choices.push({ scope: 'features', ownerKey: owner.key, id: slot.id, label: `${owner.name}: optional features`, count: slot.count,
      candidates: candidates.map(record => ({ value: record.key, label: `${record.name} (${record.publication})` })) });
    for (const key of slot.selectedKeys) {
      const record = candidates.find(entry => entry.key === key); if (!record) continue;
      const id = wizardEditorId('optional-feature', revision.sourceIdentity, slot.selectionId, slot.id, key);
      const sourceName = sourceNames.get(`${slot.selectionId}:${slot.ownerKey}`)!;
      put('features', record.name, ['features', id], createFeatureEntry(record, revision, {
        editorId: id, sourceName, userAdded: false,
      }));
      proficiencySources.set(id, { id, record, parentChoice: slot.id });
      addOwner(slot.selectionId, record, state.classes.find(entry => entry.selectionId === slot.selectionId)!.level, sourceName, '', spellLevels.get(slot.selectionId) ?? 0);
    }
  }
  const featSlots: FeatSlot[] = [];
  const pendingFeats = new Set<string>();
  const replacedFeats = new Map<string, string>();
  const reserved = new Set<string>();
  const visibleFeat = (record: ContentRecord) => matchesSourceBooks(record.publication, sourceBooks) && catalogVisible(record);
  const totalLevel = Math.max(1, state.classes.reduce((sum, entry) => sum + entry.level, 0));
  const grantFeats = (owner: ContentRecord, name: string) => {
    const result = wizardBackgroundFeats(owner, records, state.answers, visibleFeat);
    choices.push(...result.choices);
    warnings.push(...result.warnings);
    for (const choice of result.choices) {
      const next = state.answers[choice.id] ?? [];
      if (!isCompleteSelection(next, choice.count, choice.candidates.map(item => item.value))) {
        for (const key of sheet.creatorWizard?.answers[choice.id] ?? []) {
          pendingFeats.add(wizardEditorId(owner.kind + '-feat', revision.sourceIdentity, owner.key, key));
        }
        continue;
      }
      for (const key of sheet.creatorWizard?.answers[choice.id] ?? []) {
        if (!next.includes(key)) {
          const oldId = wizardEditorId(owner.kind + '-feat', revision.sourceIdentity, owner.key, key);
          replacedFeats.set(oldId, 'wizard-' + owner.kind);
        }
      }
    }
    for (const record of result.feats) {
      const origin = { id: owner.key, label: owner.name, kind: owner.kind };
      if (reserved.has(record.key) && record.data['repeatable'] !== true) {
        const shared = values.find(v => v.path[0] === 'features' && (v.value as FeatureEntryFull).contentReference?.key === record.key);
        if (shared) (shared.origins ??= []).push(origin);
        continue;
      }
      reserved.add(record.key);
      const initialId = wizardEditorId(owner.kind + '-feat', revision.sourceIdentity, owner.key, record.key);
      const id = record.data['repeatable'] === true ? initialId : sharedFeatureId(sheet, record.key, initialId);
      values.push({ scope: 'features', origins: [origin], label: record.name, path: ['features', id], repeatableFeat: record.data['repeatable'] === true,
        value: createFeatureEntry(record, revision, { editorId: id, sourceName: name, userAdded: false }) });
      const parentChoice = result.choices.find(choice => state.answers[choice.id]?.includes(record.key))?.id;
      proficiencySources.set(id, { id, record, parentChoice });
      addOwner('wizard-' + owner.kind, record, totalLevel, name, '', 9);
    }
  };
  if (state.speciesKey) {
    const record = records.get(state.speciesKey);
    if (!record || record.kind !== 'species') errors.push('The selected species is missing from this import.');
    else {
      const species = deriveSpecies({ id: 'wizard-species', key: record.key }, index, [], undefined, state.answers);
      choices.push(...species.choices.map(choice => ({ scope: 'species' as const, ownerKey: record.key, id: choice.id, label: `${record.name}: ${choice.label}`,
        count: choice.count, searchable: false,
        candidates: choice.candidates.map(value => ({ value, label: choice.label === 'size' ? sizeName(value) : capitalizeFirst(value) })) })));
      if (state.options['species'] !== false) { warnings.push(...species.diagnostics); warnings.push(...species.warnings); }
      put('species', `${record.name} species`, ['species'], { editorId: wizardEditorId('species', revision.sourceIdentity, record.key), name: record.name, source: record.publication,
        userAdded: false, contentReference: reference(record), entity: speciesSnapshot(record), notes: [], uses: foundryUses(record.foundry,{level:totalLevel,pb,character}) });
      for (const contribution of species.generated) {
        const value = object(contribution.value);
        if (contribution.field === 'sense') put('species', `${value!['sense']} sense`, ['character', 'senses', capitalizeFirst(String(value!['sense']))], value!['range']);
        if (contribution.field === 'resist' && typeof contribution.value === 'string') put('species', `${contribution.value} resistance`, ['resistances', capitalizeFirst(contribution.value)], capitalizeFirst(contribution.value));
      }
      const speedEntries = speciesSpeedEntries(speciesDefinition(record));
      for (const speed of speedEntries) put('species', `${speed.type} speed`, ['speeds', speed.id], speed);
      const movement = speciesDefinition(record).movement;
      if (movement.kind === 'defined' && movement.choice) {
        for (const contribution of species.generated.filter(value => value.field === 'speed')) {
          const value = object(contribution.value)!;
          const type = movement.choice.from.find(mode => mode === value['mode']);
          if (type && movement.choice.feet === value['number'] && !speedEntries.some(speed => speed.type === type)) {
            put('species', `${type} speed`, ['speeds', type], { id: type, type, value: { kind: 'fixed', feet: movement.choice.feet } });
          }
        }
      }
      const grantsFeats = state.options['features'] !== false && Array.isArray(record.data['feats']);
      if (declaresSpellcasting(record) || grantsFeats) {
        const name = source(wizardEditorId('species-source', revision.sourceIdentity, record.key), `${record.name} (${record.publication})`, {
          isGeneralFeatureSource: grantsFeats, isSpellcastingSource: declaresSpellcasting(record), ...sourceAbilityFlags(record) }, 'species');
        if (grantsFeats) grantFeats(record, name);
        addOwner('wizard-species', record, state.classes.reduce((sum, entry) => sum + entry.level, 0), name, '', 9);
      }
      if (state.options['species'] !== false && speciesDefinition(record).abilities.length) warnings.push('Species ability-score options remain editable under Basic Info; this prefill preserves your current scores.');
    }
  }
  // 3. Rule handlers expose candidates and validate answers before producing sheet entries.
  const backgroundKey = state.backgroundKey;
  const background = backgroundKey ? records.get(backgroundKey) : undefined;
  const backgroundName = background?.kind === 'background' ? `${background.name} (${background.publication})` : state.customBackgroundName?.trim();
  if (backgroundName) {
    const name = source(wizardEditorId('background-source', revision.sourceIdentity, background?.key ?? normalize(backgroundName)), backgroundName, { isGeneralFeatureSource: true }, 'features');
    if (background?.kind === 'background') grantFeats(background, name);
    else if (!backgroundKey) featSlots.push({ id: 'custom-background-origin', source: name, categories: ['O'],
      label: backgroundName + ' · Feat', custom: true });
  }
  if (state.options['features'] !== false) {
    for (const selection of state.classes) {
      for (const key of [selection.classKey, selection.subclassKey]) {
        if (!key) continue;
        const owner = records.get(key), name = sourceNames.get(selection.selectionId + ':' + key);
        if (!owner || !name) continue;
        const improvements = features.instances.flatMap(({ snapshot, grants }) => {
          if (normalize(snapshot.name) !== 'ability score improvement') return [];
          const grant = grants.find(g => g.selectionId === selection.selectionId && g.ownerKey === key);
          const level = grant && (grant.level ?? classDefinition(snapshot).level);
          return level ? [level] : [];
        });
        featSlots.push(...classFeatSlots(owner, selection.selectionId, selection.level, name, improvements));
      }
    }
  }
  const feats = wizardFeatPicks(featSlots, sheet, state, records, visibleFeat, reserved);
  choices.push(...feats.choices);
  // A library change can hide a saved definition. Keep its snapshot until the user replaces or clears the pick.
  for (const choice of feats.choices) {
    const answer = state.answers[choice.id]?.[0];
    if (!answer || records.has(answer) || answer === 'manual' || answer.startsWith('existing:')) continue;
    const old = sheet.creatorWizard?.featChoices?.find(entry => entry.id === choice.id);
    const entry = old?.featureId && sheet.features?.find(f => f.editorId === old.featureId && f.contentReference?.key === answer);
    if (!entry || !old?.featureId) continue;
    feats.history.find(item => item.id === choice.id)!.featureId = old.featureId;
    values.push({ scope: 'features', label: entry.name, path: ['features', old.featureId], value: entry });
    choice.featHint = entry.name + ' is missing from this library. Its saved entry will be kept unless you change this choice.';
  }
  for (const { slot, record } of feats.picks) {
    const repeatableFeat = record.data['repeatable'] === true;
    const id = wizardEditorId('feat-pick', revision.sourceIdentity, repeatableFeat ? slot.id : slot.source, record.key);
    feats.history.find(entry => entry.id === slot.id)!.featureId = id;
    const feature = createFeatureEntry(record, revision, { editorId: id, sourceName: slot.source, userAdded: false });
    if (slot.level) feature.acquiredAtLevel = slot.level;
    values.push({ scope: 'features', label: record.name, path: ['features', id], value: feature, repeatableFeat, origin: slot.label });
    proficiencySources.set(id, { id, record, parentChoice: slot.id });
    addOwner(slot.id, record, totalLevel, slot.source, '', 9);
  }
  // Linked feats use their actual content reference. With Features off, use the saved selection.
  const featuresEnabled = state.options['features'] !== false;
  if (!featuresEnabled) proficiencySources.clear();
  const savedIds = new Set(sheet.creatorWizard?.baseline.filter(entry => entry.path[0] === 'features').map(entry => entry.path[1]));
  const links = featuresEnabled ? feats.history : sheet.creatorWizard?.featChoices;
  for (const feature of sheet.features ?? []) {
    const id = feature.editorId, reference = feature.contentReference;
    if (!id || !reference || reference.sourceIdentity !== revision.sourceIdentity || proficiencySources.has(id)) continue;
    const link = links?.find(slot => slot.featureId === id);
    if (!link && (featuresEnabled || !savedIds.has(id))) continue;
    const record = records.get(reference.key);
    if (record) proficiencySources.set(id, { id, record, parentChoice: featuresEnabled ? link?.id : undefined });
  }
  if (featuresEnabled) {
    const sourceById = new Map<string, string>();
    for (const entry of values) if (entry.path[0] === 'features') {
      sourceById.set(entry.path[1], (entry.value as FeatureEntryFull).featureSourceName ?? '');
    }
    const ancestors = new Map<string, Set<string>>();
    const optionalKeys = new Set([...proficiencySources.values()].map(item => item.record.key));
    // Map iteration includes newly selected children. Exclude every ancestor, including repeatable feats.
    for (const parent of proficiencySources.values()) {
      if (parent.record.kind !== 'feat' && parent.record.kind !== 'optionalfeature') continue;
      const source = sourceById.get(parent.id) || sheet.features?.find(f => f.editorId === parent.id)?.featureSourceName || parent.record.name;
      const chain = new Set(ancestors.get(parent.id)).add(parent.record.key);
      for (const slot of followSlots(parent, source, totalLevel, warnings)) {
        const answer = state.answers[slot.id]?.[0];
        let child: ContentRecord | undefined;
        if (slot.types) {
          const candidates = recordsOfKind(records, 'optionalfeature').filter(r => !optionalKeys.has(r.key)
            && characterOption(r).featureTypes.some(type => slot.types!.includes(type))
            && (visibleFeat(r) || answer === r.key));
          choices.push({ id: slot.id, label: slot.label, scope: 'features', count: 1, searchable: true,
            candidates: [...candidates.map(r => ({ value: r.key, label: r.name + ' (' + r.publication + ')' })),
              { value: 'manual', label: 'Already handled manually' }] });
          child = candidates.find(r => r.key === answer);
          if (child) optionalKeys.add(child.key);
        } else {
          const linked = new Set(feats.history.flatMap(item => item.featureId ? [item.featureId] : []));
          const result = wizardFeatPicks([slot], sheet, state, records, visibleFeat, reserved, chain, linked);
          choices.push(...result.choices);
          feats.history.push(...result.history);
          const link = result.history[0].featureId;
          if (link) {
            const ref = sheet.features?.find(f => f.editorId === link)?.contentReference;
            const record = ref && ref.sourceIdentity === revision.sourceIdentity && records.get(ref.key);
            if (record) {
              ancestors.set(link, chain);
              proficiencySources.set(link, { id: link, record, parentChoice: slot.id });
            }
          }
          child = result.picks[0]?.record;
        }
        if (!child) continue;
        const id = wizardEditorId('follow-pick', revision.sourceIdentity, slot.id, child.key);
        if (!slot.types) feats.history[feats.history.length - 1].featureId = id;
        const feature = createFeatureEntry(child, revision, { editorId: id, sourceName: source, userAdded: false });
        if (slot.level) feature.acquiredAtLevel = slot.level;
        values.push({ scope: 'features', label: child.name, path: ['features', id], value: feature,
          repeatableFeat: child.data['repeatable'] === true, origin: slot.label });
        ancestors.set(id, chain);
        sourceById.set(id, source);
        proficiencySources.set(id, { id, record: child, parentChoice: slot.id });
        addOwner(slot.id, child, totalLevel, source, '', 9);
      }
    }
    featureTraits(proficiencySources.values(), state, values, choices, warnings);
  }
  for (const old of sheet.creatorWizard?.featChoices ?? []) {
    const next = feats.history.find(item => item.id === old.id);
    const retired = [...replacedFeats.keys()].some(id => old.id.startsWith('follow:' + id + ':'));
    if (old.featureId && (retired || next?.featureId && next.featureId !== old.featureId)) {
      replacedFeats.set(old.featureId, old.id);
    }
  }
  const proficiencies = deriveProficiencyGrants(state.classes, index, state.answers, state.speciesKey,
    manualSkillRanks(sheet), { language: { any: LANGUAGE_NAMES.filter(name => name !== 'other') } },
    sourceBooks, backgroundKey, state.customBackgroundName, [...proficiencySources.values()]);
  if (state.options['proficiencies'] !== false) warnings.push(...proficiencies.diagnostics.filter(message => !message.startsWith('Select ')));
  const hint = proficiencyHints(sheet, state, proficiencies, records);
  const dependent = new Map<string, WizardChoice[]>();
  function addProficiencyChoice(item: WizardChoice) {
    const parent = proficiencies.parents.get(item.id);
    if (!parent) { choices.push(item); return; }
    const items = dependent.get(parent) ?? [];
    items.push(item);
    dependent.set(parent, items);
  }
  for (const choice of proficiencies.packages) {
    addProficiencyChoice({ scope: 'proficiencies', ownerKey: choice.ownerKey, id: choice.id,
      label: `${records.get(choice.ownerKey)?.name ?? 'Character'}: proficiency options`, count: 1, searchable: false,
      candidates: choice.options.map(option => ({ value: option.value, label: `Option ${Number(option.value) + 1}: ${Object.keys(option.data).join(', ')}` })) });
  }
  const pickedSkills = new Set<string>();
  for (const choice of proficiencies.choices) {
    const custom = choice.ownerKey === CUSTOM_BACKGROUND_PROFICIENCY_OWNER;
    const owner = custom ? state.customBackgroundName!.trim() : records.get(choice.ownerKey)?.name ?? 'Character';
    const title = choice.expertise ? 'expertise' : choice.kinds ? 'proficiencies' : choice.kind + ' proficiencies';
    addProficiencyChoice({
      scope: 'proficiencies', ownerKey: custom ? undefined : choice.ownerKey, id: choice.id,
      label: owner + ': ' + title, count: choice.count, searchable: custom || !!choice.kinds,
      candidates: choice.candidates.map(value => {
        const record = records.get(value);
        const picked = !choice.expertise && (choice.kinds?.get(value) ?? choice.kind) === 'skill'
          && state.answers[choice.id]?.includes(value);
        const expertise = picked && pickedSkills.has(value);
        if (picked) pickedSkills.add(value);
        return { value, expertise, takenBy: hint(choice, value), badge: choice.kinds?.get(value),
          label: record ? `${record.name} (${record.publication})` : value };
      }),
    });
  }
  for (const [parent, items] of dependent) {
    const position = choices.findIndex(item => item.id === parent);
    choices.splice(position < 0 ? choices.length : position + 1, 0, ...items);
  }
  for (const entry of proficiencies.generated) {
    const ownerKey = proficiencies.owners.get(entry.origin);
    const owner = ownerKey ? records.get(ownerKey) : undefined;
    const origin = ownerKey === CUSTOM_BACKGROUND_PROFICIENCY_OWNER ? state.customBackgroundName?.trim()
      : owner ? `${owner.name} (${owner.publication})` : undefined;
    const proficiency = (label: string, path: string[], value: unknown) => put('proficiencies', label, path, value, origin,
      origin ? [{ id: entry.choiceId ?? entry.origin, kind: owner?.kind ?? 'Background', label: origin, rank: entry.rank }] : []);
    const path = proficiencyPath(entry.kind, entry.target, records);
    const label = path.at(-1)!;
    if (entry.kind === 'save') proficiency(`${label} saving throw`, path, label);
    else if (entry.kind === 'skill') proficiency(entry.target + (entry.rank === 2 ? ' expertise' : ' proficiency'), path, entry.rank === 2 ? 'EXPERTISE' : entry.rank === .5 ? 'HALF' : 'PROFICIENT');
    else if (entry.kind === 'weapon' && path[0] === 'character') proficiency(`${entry.target} weapons`, path, true);
    else if (entry.kind === 'language') proficiency(`${entry.target} language`, path, label);
    else if (entry.kind === 'tool') {
      const record = records.get(entry.target);
      proficiency(`${label} tool`, path, record ? {
        contentKey: record.key, sourceIdentity: revision.sourceIdentity, revisionId: revision.id, snapshot: structuredClone(record),
      } : true);
    } else proficiency(label, path, label);
  }
  const modifiers = Object.fromEntries(DEFENSE_ABILITIES.map(({ key }) =>
    [key.slice(0, 3), Math.floor(((scores?.[key] ?? 10) - 10) / 2)]));
  for (const { owner, label, source: sourceName, spellbookSource } of owners) {
    const contributor = { id: JSON.stringify([owner.selectionId, owner.ownerKey]), kind: records.get(owner.ownerKey)?.kind ?? 'Spell grant', label };
    const result = deriveSpellGrants([owner], index, [], state.answers);
    if (state.options['spells'] !== false) warnings.push(...result.diagnostics.filter(message => !message.includes('Select ') && !message.includes('Choose additionalSpells'))
      .map(message => `${label}: ${message}`));
    choices.push(...result.choices.map(choice => ({ scope: 'spells' as const, ownerKey: owner.ownerKey, id: choice.id, label: `${label}: spells`, count: choice.count,
      candidates: choice.candidates.map(value => ({ value, label: `${records.get(value)?.name} (${records.get(value)?.publication})` })) })));
    for (const expanded of result.expanded) addSpell(records.get(expanded.contentKey)!, sourceName, 'KNOWN', [], 'grant', contributor);
    for (const instance of result.instances) {
      const uses = spellUseTrackers(instance.grants, modifiers);
      // Known levelled spells granted to a spellbook caster are learned, not prepared.
      // Keep innate casts, known cantrips and explicit prepared grants immediately usable.
      if (spellbookSource && instance.list === 'known' && spellDefinition(instance.snapshot).level > 0) {
        addSpell(instance.snapshot, spellbookSource, 'SPELLBOOK', uses, 'grant', contributor);
        continue;
      }
      addSpell(instance.snapshot, sourceName, 'KNOWN', [], 'grant', contributor);
      // Explicit additionalSpells grants are usable spells, including known cantrips such
      // as Arcane Trickster's Mage Hand. Expanded lists above only provide eligibility.
      addSpell(instance.snapshot, sourceName, 'PREPARED', uses, 'grant', contributor);
    }
  }
  for (const selection of state.classes) {
    const details = castingDetails.get(selection.selectionId);
    if (!details) continue;
    for (const key of [selection.classKey, selection.subclassKey]) {
      const source = key && sourceNames.get(selection.selectionId + ':' + key);
      if (!source) continue;
      const origins = spellOrigins.get(source);
      if (!origins) continue;
      const count = [...origins.values()].filter(origin => origin === 'grant').length;
      if (count) details.automatic.push({ source, count });
      if (source === details.source) details.extra = origins.size - count;
    }
  }
  for (const [id, entry] of spells) put('spells', `${entry.name}: ${entry.listType?.toLowerCase()}`, ['spells', id], entry, undefined, spellGrants.get(id));
  const uniqueChoices = [...new Map(choices.filter(choice => !choice.scope || state.options[choice.scope] !== false).map(choice => [choice.id, choice])).values()];
  const unresolved = uniqueChoices.filter(choice => {
    const answer = state.answers[choice.id] ?? [];
    return !isCompleteSelection(answer, choice.count, choice.candidates.map(candidate => candidate.value));
  });
  // 4. Reconcile with the last baseline. Each entry and its children are evaluated separately.
  const proposedSources = values.filter(entry => entry.path[0] === 'sources').map(entry => entry.value as FeatureSource);
  const movementOptions = new Map<string,string>();
  const targets = new Set(values.flatMap(v => {
    const key = v.path[0] === 'features' && (v.value as FeatureEntryFull).contentReference?.key;
    const record = key && records.get(key);
    return record ? foundryCost(record)?.key ?? [] : [];
  }));
  for (const grant of values) {
    if (grant.path[0] !== 'features') continue;
    const feature = grant.value as FeatureEntryFull;
    const key = feature.contentReference?.key;
    const record = key && records.get(key);
    if (!record || !record.foundry || feature.userAdded) continue;
    const context = contexts.get(grant.path[1]) ?? {level:totalLevel,pb,character};
    // Transfer effects may still depend on armor or other play-time conditions.
    const walk = values.find(v => v.path[0] === 'speeds' && v.path[1] === 'walk');
    if (walk && featuresEnabled && state.options['species'] !== false) {
      for (const effect of foundryRows(record.foundry['effects'])) {
        if (!effect['transfer'] || effect['disabled'] || effect['duration']) continue;
        for (const change of foundryRows(effect['changes'])) {
          if (change['key'] !== 'system.attributes.movement.walk' || change['mode'] !== 'ADD') continue;
          const feet = quantity(change['value'],context);
          const option = 'walk:' + grant.path[1];
          if (!feet || movementOptions.has(option)) continue;
          movementOptions.set(option,record.name + ' (+' + feet + ' ft walking speed)');
          const speed = walk.value as import('../models/character-speed').CharacterSpeed;
          if (state.options[option] && speed.value.kind === 'fixed') speed.value.feet += feet;
        }
      }
    }
    const uses = foundryUses(record.foundry,context);
    const hint = combatHint(record,context);
    if (hint) feature.combatHint = hint;
    if (resourceColumns.some(c => c.featureKey === key)) continue;
    const owner = proposedSources.find(s => s.name === feature.featureSourceName);
    const tablePool = resourceColumns.find(c => c.kind === 'counter' && c.sourceId === owner?.editorId
      && [normalize(record.name),normalize(record.name)+'s'].includes(normalize(c.name)));
    if ((targets.has(record.key) || tablePool) && uses.length === 1 && owner?.editorId && uses[0].tag === record.name) {
      const use = uses[0];
      mergeDeclared(resourceColumns,[{id:wizardEditorId('pool',owner.editorId,record.key,record.name),
        sourceId:owner.editorId,owner:owner.name ?? record.name,table:record.name,featureKey:record.key,
        name:record.name,kind:'counter',value:resolveUsesTotal(use.total,character),total:use.total,
        recovery:use.freeUsesRegainCondition as WizardResourceColumn['recovery']}]);
    } else if (uses.length && !feature.uses?.length) feature.uses = uses;
  }
  const retired = retiredClassPaths(sheet, state, revision.sourceIdentity, values);
  const currentSources = sheet.character?.featureSources ?? [];
  const resourceSources = overrideSections.includes('sources') ? [...proposedSources, ...currentSources] : [...currentSources, ...proposedSources];
  values.push(...wizardResourceValues(sheet, state, resourceColumns, resourceSources));
  const speciesRecord = state.speciesKey && records.get(state.speciesKey);
  describeGrants(values, classes, speciesRecord ? { id: speciesRecord.key, label: speciesRecord.name, kind: 'Species' } : undefined);
  values = groupWizardGrants(values);
  // Generate all children before merging so links and notes obey the same rules as trackers.
  const speciesGrant = values.find(v => v.path[0] === 'species');
  if (speciesGrant && state.speciesKey) {
    updateSpeciesChoiceNotes(speciesGrant.value as NonNullable<ExportedCharacter['species']>,
      uniqueChoices.filter(choice => choice.scope !== 'features' && choice.ownerKey === state.speciesKey), state.answers);
  }
  for (const grant of values) {
    if (grant.path[0] !== 'features') continue;
    const key = (grant.value as FeatureEntryFull).contentReference?.key;
    const record = key && records.get(key);
    if (record && (record.data['consumes'] || foundryCost(record,resourceColumns.some(c => c.featureKey === record.key)))) consumers.push({ featureId: grant.path[1], record, columns:resourceColumns });
  }
  const pools = new Map(sheet.resources?.map(pool => [pool.id, pool]));
  const generatedPools = new Set(sheet.creatorWizard?.baseline.filter(b => b.path[0] === 'resources' && !b.locked).map(b => b.path[1]));
  const proposedPools = values.filter(v => v.path[0] === 'resources');
  for (const id of generatedPools) if (!proposedPools.some(v => v.path[1] === id)) pools.delete(id);
  for (const grant of proposedPools) {
    if (!pools.has(grant.path[1]) || generatedPools.has(grant.path[1])) pools.set(grant.path[1], grant.value as NonNullable<ExportedCharacter['resources']>[number]);
  }
  const linkDraft = { character: { featureSources: resourceSources }, resources: [...pools.values()],
    features: values.filter(v => v.path[0] === 'features').map(v => v.value as FeatureEntryFull) };
  const resourceSuggestions = featuresEnabled ? suggestResourceLinks(linkDraft, consumers, acceptedLinks, sheet) : [];
  // A pending selection is not a confirmed removal.
  for (const choice of sheet.creatorWizard?.featChoices ?? []) {
    if (choice.featureId && unresolved.some(item => item.id === choice.id)) pendingFeats.add(choice.featureId);
  }
  const proposal = mergeWizardPrefill(sheet, state, values, overrideSections, replacedFeats, retired, pendingFeats);
  if (retired.size) notices.push('Removing a class also removes its wizard entries, including their notes and trackers. Review removals before applying.');
  // Migrate spent charges only when the generated local tracker actually became a shared cost.
  for (const {featureId,record} of consumers) {
    if (foundryCost(record,true)?.key !== record.key) continue;
    const before = sheet.features?.find(f => f.editorId === featureId);
    const after = proposal.sheet.features?.find(f => f.editorId === featureId);
    if (!before?.uses?.length || !after?.resourceLinks?.length || after.uses?.length === before.uses.length) continue;
    const prior = sheet.creatorWizard?.baseline.find(b => b.path[0] === 'features' && b.path[1] === featureId);
    const slots = childSlots(prior,'uses',before.uses);
    const tracker = before.uses.find((u,i) => childStatus('uses',u,slots[i]) === 'Matches wizard');
    const id = after.resourceLinks.find(link => resourceColumns.some(c => c.featureKey === record.key && c.id === link.resourceId))?.resourceId;
    const pool = proposal.sheet.resources?.find(r => r.id === id);
    if (tracker && pool && !sheet.resources?.some(r => r.id === id)) pool.used = tracker.used;
  }
  if (featuresEnabled && state.options['proficiencies'] !== false) {
    // Committed swaps must not resurrect stale answers when a feat is picked again.
    const answers = proposal.sheet.creatorWizard!.answers;
    for (const id of Object.keys(answers)) {
      if (!id.startsWith('["proficiency-')) continue;
      try {
        const [kind, , featureId] = JSON.parse(JSON.parse(id)[1]);
        if (kind === 'feature-proficiency' && !proficiencySources.has(featureId)) delete answers[id];
      } catch { /* Leave unrecognized legacy answers intact. */ }
    }
  }
  if (state.options['features'] !== false) {
    const active = new Set(uniqueChoices.map(choice => choice.id));
    const answers = proposal.sheet.creatorWizard!.answers;
    for (const id of Object.keys(answers)) {
      if ((id.startsWith('follow:') || id.startsWith('feature-resist:')) && !active.has(id)) delete answers[id];
    }
    for (const choice of unresolved) {
      if (choice.id.startsWith('background-feats:') || choice.id.startsWith('species-feats:')) {
        feats.history.push({ id: choice.id, label: choice.label });
      }
    }
    proposal.sheet.creatorWizard!.featChoices = feats.history;
  }
  if (backgroundKey && background?.kind !== 'background') errors.push('The selected background is missing from this import.');
  const nextBackground = background?.kind === 'background'
    ? { name: background.name, source: background.publication, entity: characterOptionSourceData(background), contentReference: reference(background) }
    : state.customBackgroundName?.trim() ? { name: state.customBackgroundName.trim() } : undefined;
  if (JSON.stringify(sheet.background) !== JSON.stringify(nextBackground)) proposal.changes.push({ path: ['background'], label: 'Background', action: nextBackground ? sheet.background ? 'Update' : 'Fill' : 'Remove' });
  if (nextBackground) proposal.sheet.background = nextBackground; else delete proposal.sheet.background;
  const classRows = [...(sheet.classes ?? []).filter(entry => entry.custom).map(entry => structuredClone(entry)), ...state.classes.flatMap(selection => {
    const record = records.get(selection.classKey); if (!record) return [];
    const subclass = selection.subclassKey ? records.get(selection.subclassKey) : undefined;
    return [{ name: record.name, subclass: subclass?.name, level: selection.level, classKey: record.key, subclassKey: subclass?.key }];
  })];
  if (JSON.stringify(sheet.classes) !== JSON.stringify(classRows)) proposal.changes.push({ path: ['classes'], label: 'Displayed classes and levels', action: sheet.classes?.length ? 'Update' : 'Fill' });
  proposal.sheet.classes = classRows;
  if (classRows.length) {
    const level = classRows.reduce((total, entry) => total + entry.level, 0);
    proposal.sheet.character!.level = level;
    // Identity rows determine the final level even when an older standalone level was manual.
    // Review the actual result rather than reporting an edit as kept and then replacing it.
    proposal.changes = proposal.changes.filter(change => change.path[0] !== 'character' || change.path[1] !== 'level');
    if (sheet.character?.level !== level) proposal.changes.push({ path: ['character', 'level'], label: 'Character level', action: sheet.character?.level == null ? 'Fill' : 'Update' });
  }
  applyWizardBonusEdits(proposal.sheet, bonusEdits);
  applyAbilityBonuses(proposal.sheet);
  return { ...proposal, movementOptions, notices: [...new Set([...notices, ...proposal.matches])], castingDetails, resourceColumns, resourceSuggestions, values, hpContributions, hpErrors, errors: [...new Set(errors)], warnings: [...new Set(warnings)], choices: uniqueChoices, unresolved,
    summary: { level: proposal.sheet.character?.level ?? state.classes.reduce((sum, entry) => sum + entry.level, 0), maxHp: state.options['hp'] === false ? sheet.character?.maxHp ?? 0 : Math.max(0, maxHp),
      features: values.filter(entry => entry.path[0] === 'features').length, spells: spells.size } };
}
