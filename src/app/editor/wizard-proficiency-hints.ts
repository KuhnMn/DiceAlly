import { saveKey, skillKey } from '../models/character-proficiencies';
import { SKILL_ABILITIES, ProficiencyContribution } from '../rules/derived-stats';
import type { ContentRecord } from '../content/content.model';
import type { ExportedCharacter } from '../models/character.model';
import { CUSTOM_BACKGROUND_PROFICIENCY_OWNER, deriveProficiencyGrants, ProficiencyChoice } from '../rules/proficiency-rules';
import { capitalizeFirst } from '../text';
import { wizardStatus } from './wizard-bookkeeping';
import { readWizardValue, WizardState } from './wizard-prefill';

// Use the same keys for detecting existing values and writing the proposal.
export function proficiencyPath(kind: ProficiencyChoice['kind'], target: string, records: ReadonlyMap<string, ContentRecord>) {
  const base = ['character', 'proficiencies'];
  const record = records.get(target);
  switch (kind) {
    case 'save': return ['saves', saveKey(target)];
    case 'skill': return [...base, 'skills', skillKey(target)];
    case 'language': return ['languages', capitalizeFirst(target)];
    case 'tool': return [...base, 'tools', record ? `${record.name} (${record.publication})` : capitalizeFirst(target)];
    case 'weapon':
      if (['simple', 'martial'].includes(target)) return [...base, target + 'Weapons'];
      return ['custom', record?.name ?? capitalizeFirst(target)];
    case 'armor': return ['custom', record?.name ?? capitalizeFirst(target + ' armor')];
  }
}

export function proficiencyHints(sheet: ExportedCharacter, state: WizardState, grants: ReturnType<typeof deriveProficiencyGrants>,
  records: ReadonlyMap<string, ContentRecord>) {
  const history = sheet.creatorWizard;
  const baseline = new Map(history?.baseline.map(entry => [JSON.stringify(entry.path), entry]));
  const kept = new Set(history?.protectedPaths.map(path => JSON.stringify(path)));
  const sources = new Map<string, { owner: string; choiceId?: string }[]>();
  const add = (kind: ProficiencyChoice['kind'], target: string, owner: string, choiceId?: string) => {
    const key = JSON.stringify(proficiencyPath(kind, target, records));
    const entries = sources.get(key) ?? [];
    entries.push({ owner, choiceId });
    sources.set(key, entries);
  };
  for (const grant of grants.generated) {
    if (!grant.choiceId) add(grant.kind, grant.target, grants.owners.get(grant.origin)!);
  }
  // Partial multi-select answers are visible immediately, before they can be applied.
  for (const choice of grants.choices) {
    for (const target of state.answers[choice.id] ?? []) {
      if (choice.candidates.includes(target)) add(choice.kinds?.get(target) ?? choice.kind, target, choice.ownerKey, choice.id);
    }
  }
  return (choice: ProficiencyChoice, value: string): string | undefined => {
    const path = proficiencyPath(choice.kinds?.get(value) ?? choice.kind, value, records);
    const key = JSON.stringify(path);
    const current = readWizardValue(sheet, path);
    const previous = baseline.get(key);
    const labels = new Set<string>();
    if (current && current !== 'NONE' && (!previous || wizardStatus(previous, current, kept.has(key)) !== 'Matches wizard')) {
      labels.add(current === 'HALF' ? 'Manual · Half' : current === 'EXPERTISE' ? 'Manual · Expertise' : 'Manual');
    }
    for (const source of sources.get(key) ?? []) {
      if (source.choiceId === choice.id) continue;
      labels.add(source.owner === CUSTOM_BACKGROUND_PROFICIENCY_OWNER ? state.customBackgroundName!.trim()
        : records.get(source.owner)?.name ?? 'Wizard');
    }
    return [...labels].join(' · ') || undefined;
  };
}

// Old wizard grants may disappear this run. Only independent skills qualify by themselves.
export function manualSkillRanks(sheet: ExportedCharacter): ProficiencyContribution[] {
  const ranks: ProficiencyContribution[] = [];
  const history = sheet.creatorWizard;
  for (const target of Object.keys(SKILL_ABILITIES)) {
    const path = proficiencyPath('skill', target, new Map());
    const current = readWizardValue(sheet, path);
    if (current !== 'PROFICIENT' && current !== 'EXPERTISE') continue;
    const matches = (entry: string[]) => entry.length === path.length && entry.every((part, i) => part === path[i]);
    const old = history?.baseline.find(item => matches(item.path));
    if (old && wizardStatus(old, current, !!history?.protectedPaths.some(matches)) === 'Matches wizard') {
      if (old.manualSkill) ranks.push({ kind: 'skill', target, origin: 'manual', rank: 1 });
    } else ranks.push({ kind: 'skill', target, origin: 'manual', rank: current === 'EXPERTISE' ? 2 : 1 });
  }
  return ranks;
}
