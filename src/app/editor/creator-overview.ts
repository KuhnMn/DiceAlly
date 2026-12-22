import { calculateAbilityBonuses } from '../models/ability-score-bonuses';
import { ExportedCharacter } from '../models/character.model';
import { CharacterHelpersService } from '../sheet/character-helpers.service';
import { EDITOR_PAGES, EditorPage } from './editor-pages';
import { spellIdentity } from './spell-selection';
import { wizardFollowUps } from './wizard-guidance';
import { wizardFingerprint } from './wizard-fingerprint';
import { readWizardValue } from './wizard-prefill';

export interface CreatorTarget { page: EditorPage; section?: string; field?: 'name' | 'maxHp'; }

export const PAGE_GUIDE: Record<EditorPage, { icon: string; edit: string; wizard: string }> = {
  'Basic Info': {
    icon: 'head', edit: 'Enter a name and base scores. Open Class, Level & HP to edit classes or health. Values shows how bonuses and equipment affect your totals.',
    wizard: 'The wizard uses your scores for its preview. Applying it can replace displayed library classes and background, and prefill HP and hit dice. Review the changes before applying.'
  },
  'Proficiencies & More': {
    icon: 'tally', edit: 'Tap a skill circle to change training. Enter only extra modifiers under Manual bonus. Saving throws can include equipped items.',
    wizard: 'Review suggested skills, saves and languages. You can adjust them here after applying the wizard.'
  },
  'Feature (Re-)Sources': {
    icon: 'stack', edit: 'Group features and spells by source. Choose their abilities, set up shared resources and manage spell slots here.',
    wizard: 'Check the proposed sources and slot pools before applying. Review custom resources and their links separately.'
  },
  'Species & Features': {
    icon: 'list', edit: 'Choose a species, then browse the feature types. Open an entry to add trackers, notes or a combat shortcut.',
    wizard: 'The wizard can prefill species and features. Check any remaining choices and set up stat bonuses in Basic Info.'
  },
  'Spells': {
    icon: 'book', edit: 'Add spells to your list, then prepare them from Available spells. Use the spellbook control for sources with a spellbook.',
    wizard: 'The wizard can suggest a spell list and slots. Check your prepared selection separately.'
  },
  'Items': {
    icon: 'box', edit: 'Add equipment and set quantity, equipped status and attunement. Check Values for the effect on armor class and saves.',
    wizard: 'Choose starting equipment yourself after class setup.'
  },
  'Companions': {
    icon: 'head', edit: 'Add creatures and objects you want to track on the sheet. Open an entry to customize it.',
    wizard: 'Add companions here when relevant to your character.'
  },
  'Bastions': {
    icon: 'stack', edit: 'Add facilities or a floor plan if your campaign uses bastions.',
    wizard: 'Bastions are optional and managed separately from class setup.'
  },
  'Combat': {
    icon: 'swords', edit: 'Bookmark entries from other pages or create custom actions. Review changed suggestions before updating linked actions.',
    wizard: 'After a level change, check your shortcuts and add the actions you use most.'
  },
  'Notes': {
    icon: 'file', edit: 'Keep general notes here. For a note about a specific spell or feature, open that entry and choose Notes.',
    wizard: 'You manage these notes independently of the wizard.'
  },
  'Sheet Settings': {
    icon: 'eye', edit: 'Choose which pages you see during play. Hiding a page keeps its contents.',
    wizard: 'You control the sheet layout independently of your class choices.'
  }
};

export function creatorPages(sheet: ExportedCharacter, helpers: CharacterHelpersService) {
  const c = sheet.character ?? {};
  const p = c.proficiencies ?? {};
  const trained = Object.values(p.skills ?? {}).filter(value => helpers.skillProficiencyLevel(value) !== 'NONE').length;
  const count = trained + (p.savingThrows?.length ?? 0) + (p.languages?.length ?? 0) +
    Object.keys(p.tools ?? {}).length + (p.custom?.length ?? 0) +
    [p.simpleWeapons, p.martialWeapons, p.initiative, p.jackOfAllTrades].filter(Boolean).length + (c.advantageOn?.length ?? 0);
  const totals: Record<EditorPage, number | string> = {
    'Basic Info': 'Lv ' + (c.level ?? '–'),
    'Proficiencies & More': count,
    'Feature (Re-)Sources': c.featureSources?.length ?? 0,
    'Species & Features': sheet.features?.length ?? 0,
    'Spells': new Set(sheet.spells?.map(spellIdentity)).size,
    'Items': sheet.inventory?.length ?? 0,
    'Companions': (sheet.monsters?.length ?? 0) + (sheet.objects?.length ?? 0),
    'Bastions': sheet.bastion?.facilities?.length ?? 0,
    'Combat': sheet.combatActions?.length ?? 0,
    'Notes': sheet.notes?.length ?? 0,
    'Sheet Settings': ''
  };
  const rows = EDITOR_PAGES.map((page, index) => ({ page, index, icon: PAGE_GUIDE[page].icon, total: totals[page] }));
  return [
    { title: 'Character', rows: rows.slice(0, 3) },
    { title: 'Abilities & equipment', rows: rows.slice(3, 7) },
    { title: 'Play & settings', rows: rows.slice(7) }
  ];
}

const targets: Record<string, Partial<CreatorTarget>> = {
  name: { field: 'name' }, classes: { section: 'combat' }, hp: { section: 'combat', field: 'maxHp' },
  abilities: { section: 'scores' }, background: { section: 'background' }
};

export function creatorReview(sheet: ExportedCharacter) {
  const checks = wizardFollowUps(sheet).map(item => ({ ...item, ...targets[item.id] }));
  const bonusChoices = calculateAbilityBonuses(sheet).sources.filter(entry => !entry.ready);
  if (bonusChoices.length) checks.push({ id: 'bonuses', page: 'Basic Info', section: 'bonuses',
    label: 'Stat bonuses', detail: bonusChoices.map(entry => entry.source.name + ' · ' + entry.status).join(', ') });
  const spells = sheet.spells ?? [];
  const sources = new Set(sheet.character?.featureSources?.filter(source => source.isSpellcastingSource).map(source => source.name));
  const missing = new Set(spells.filter(spell => !spell.castingSourceName || !sources.has(spell.castingSourceName)).map(spellIdentity)).size;
  if (missing) checks.push({ id: 'casting', page: 'Spells', label: 'Casting source',
    detail: missing === 1 ? 'One spell has no matching casting source.' : missing + ' spells have no matching casting source.' });
  return [
    { title: 'Check your entries', items: checks.filter(item => ['name', 'hp', 'abilities', 'bonuses', 'casting'].includes(item.id)) },
    { title: 'Optional next steps', items: checks.filter(item => ['classes', 'species', 'background', 'equipment', 'spells'].includes(item.id)) }
  ];
}

function wizardPage([kind, field]: string[]): EditorPage {
  if (kind === 'spells') return 'Spells';
  if (kind === 'features' || kind === 'species') return 'Species & Features';
  if (['slots', 'resources', 'sources'].includes(kind)) return 'Feature (Re-)Sources';
  if (['languages', 'saves', 'custom'].includes(kind) || field === 'proficiencies') return 'Proficiencies & More';
  return 'Basic Info';
}

// Compare only tracked definitions, with the same exclusions as the wizard merge.
// An absent baseline cannot tell us whether an entry was typed, imported or generated.
export function wizardComparison(sheet: ExportedCharacter) {
  const history = sheet.creatorWizard;
  const protectedKeys = new Set(history?.protectedPaths?.map(path => JSON.stringify(path)));
  return (history?.baseline ?? []).map(entry => {
    const current = readWizardValue(sheet, entry.path);
    const definition = ['features', 'spells', 'species'].includes(entry.path[0]);
    const status = current === undefined ? 'Removed'
      : protectedKeys.has(JSON.stringify(entry.path)) ? 'Kept existing'
      : wizardFingerprint(current, definition) === (entry.editFingerprint ?? entry.fingerprint) ? 'Matches wizard' : 'Changed';
    return { label: entry.label, page: wizardPage(entry.path), status, path: entry.path };
  });
}
