import { recordsOfKind } from './wizard-catalog';
import { characterOption } from '../content/character-option-adapter';
import { ContentRecord, normalize, object } from '../content/content.model';
import { ExportedCharacter } from '../models/character.model';
import type { WizardChoice } from './class-wizard-preview';
import { wizardEditorId } from './editor-identity';
import { suggestedFirst } from '../search-ranking';
import { featureCategoryLabel, featureTypeOf } from './feature-selection';
import type { WizardState } from './wizard-prefill';

// Categories rank suggestions. They never restrict a feat choice.
export function featCategoryInfo(categories: readonly string[], category?: string | null) {
  return {
    badge: category || '–',
    suggested: categories.includes(category ?? '') || category === 'D' && categories.includes('O'),
  };
}

export function featSuggestionHint(categories: readonly string[]) {
  const suggested = new Set(categories);
  if (suggested.has('O')) suggested.add('D');
  const labels = [...suggested].map(featureCategoryLabel);
  return (labels.length ? labels.join(' and ') + ' first. ' : '') + 'Check prerequisites for your choice.';
}

export interface FeatSlot {
  id: string;
  source: string;
  label: string;
  categories: string[];
  level?: number;
  custom?: boolean;
}

export function progressionGains(progression: unknown, level: number, immediate = false) {
  const gains: { at: number; n: number }[] = [];
  for (let at = immediate ? 0 : 1; at <= Math.min(20, level); at++) {
    const count = Array.isArray(progression) ? progression[at - 1] - (progression[at - 2] ?? 0)
      : object(progression)?.[at ? String(at) : '*'];
    if (typeof count !== 'number' || !Number.isInteger(count) || count > 20) continue;
    for (let n = 0; n < count; n++) gains.push({ at, n });
  }
  return gains;
}

export function classFeatSlots(owner: ContentRecord, selectionId: string, level: number, source: string,
  improvements: number[]): FeatSlot[] {
  const slots: FeatSlot[] = [];
  const add = (at: number, name: string, categories: string[], position: number) => {
    const id = wizardEditorId('feat-choice', selectionId, owner.key, String(at), normalize(name), String(position));
    if (!slots.some(slot => slot.id === id)) slots.push({ id, source, categories, level: at,
      label: `${source} · Level ${at} · ${name}${position ? ' ' + (position + 1) : ''}` });
  };
  // Arrays are cumulative totals. A keyed progression grants that many picks at the exact level.
  const rows = owner.data['featProgression'];
  for (const row of Array.isArray(rows) ? rows : []) {
    const data = object(row);
    const progression = data?.['progression'], categories = data?.['category'], name = data?.['name'];
    if (typeof name !== 'string' || !Array.isArray(categories) || !categories.every(c => typeof c === 'string')) continue;
    for (const { at, n } of progressionGains(progression, level)) add(at, name, categories, n);
  }
  // Many imports omit ASIs from featProgression but include the actual granted feature.
  for (const at of improvements) add(at, 'Ability Score Improvement', ['G'], 0);
  return slots.sort((a, b) => a.level! - b.level!);
}

export function wizardFeatPicks(slots: FeatSlot[], sheet: ExportedCharacter, state: WizardState,
  records: ReadonlyMap<string, ContentRecord>, visible: (record: ContentRecord) => boolean, reserved: Set<string>,
  ancestors = new Set<string>(), linkedIds = new Set<string>()) {
  const choices: WizardChoice[] = [];
  const picks: { slot: FeatSlot; record: ContentRecord }[] = [];
  const history: NonNullable<WizardState['featChoices']> = [];
  if (!slots.length) return { choices, picks, history };
  const managed = new Set(sheet.creatorWizard?.baseline.filter(b => b.path[0] === 'features').map(b => b.path[1]));
  const manual = sheet.features?.filter(f => featureTypeOf(f) === 'FEAT' && f.editorId && !managed.has(f.editorId)) ?? [];
  const catalog = recordsOfKind(records, 'feat').filter(r => visible(r)).sort((a,b) => a.name.localeCompare(b.name));
  const categories = new Map(catalog.map(record => [record.key, characterOption(record).category]));
  const claimed = new Map<string, string>();
  for (const slot of slots) {
    const key = state.answers[slot.id]?.[0];
    if (key && !claimed.has(key)) claimed.set(key, slot.id);
  }
  for (const slot of slots) {
    const answer = state.answers[slot.id]?.[0];
    const free = (key: string) => !claimed.has(key) || claimed.get(key) === slot.id;
    const existing = manual.filter(f => !linkedIds.has(f.editorId!) && !ancestors.has(f.contentReference?.key ?? '') && free('existing:' + f.editorId));
    const candidates: WizardChoice['candidates'] = existing.map(f => ({ value: 'existing:' + f.editorId, label: `Link Existing · ${f.name} (${f.source})`,
      ...featCategoryInfo(slot.categories, f.featEntity?.category) }));
    const saved = answer && records.get(answer);
    const hidden = saved && saved.kind === 'feat' && !catalog.includes(saved);
    const available = hidden ? [saved, ...catalog] : catalog;
    if (hidden) categories.set(saved.key, characterOption(saved).category);
    const options = available.filter(r => !ancestors.has(r.key) && (r.data['repeatable'] === true ||
      (free(r.key) && !reserved.has(r.key) && !manual.some(f => f.contentReference?.key === r.key || f.name === r.name && f.source === r.publication))));
    candidates.push(...options.map(r => ({ value: r.key, label: `${r.name} (${r.publication})`,
      ...featCategoryInfo(slot.categories, categories.get(r.key)) })));
    candidates.sort(suggestedFirst);
    candidates.push({ value: 'manual', label: 'Already handled manually', suggested: false });
    const hint = featSuggestionHint(slot.categories);
    choices.push({ id: slot.id, label: slot.label, scope: 'features', count: 1, candidates,
      featHint: candidates.length === 1 ? 'No matching feats. Check source books or finish manually.' : hint });
    const linked = existing.find(f => 'existing:' + f.editorId === answer);
    const record = options.find(r => r.key === answer);
    if (record) {
      reserved.add(record.key);
      picks.push({ slot, record });
    }
    history.push({ id: slot.id, label: slot.label, featureId: linked?.editorId, manual: answer === 'manual', custom: slot.custom });
  }
  return { choices, picks, history };
}
