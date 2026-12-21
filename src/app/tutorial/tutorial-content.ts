import type { EditorPage } from '../editor/editor-pages';

interface TutorialAction {
  icon: string;
  control: string;
  detail: string;
}

interface TutorialStep {
  id: string;
  title: string;
  route: '/tutorial/creator' | '/tutorial/sheet';
  page?: EditorPage;
  sheetPage?: 'Sheet' | 'Features' | 'Spells';
  actions: readonly TutorialAction[];
}

export const tutorialSteps: readonly TutorialStep[] = [
  { id: 'scores', title: 'Set Your Base Scores', route: '/tutorial/creator', page: 'Basic Info', actions: [
    { icon: 'edit', control: 'Character Name', detail: 'Keep Rowan or enter another name.' },
    { icon: 'plus', control: 'Constitution', detail: 'In Ability Scores, enter 16 in the Constitution field. Check that the modifier changes to +3.' },
  ] },
  { id: 'wizard', title: 'Try the Class Wizard', route: '/tutorial/creator', page: 'Basic Info', actions: [
    { icon: 'wand', control: 'Class Wizard', detail: 'Tap the wand in the Creator toolbar. Under Classes & Species, choose a class and set Level to 1.' },
    { icon: 'list', control: 'Choices', detail: 'Make the selections shown for your class. If you have no rules installed, close the wizard and continue with Rowan’s example entries.' },
    { icon: 'check', control: 'Review → Apply to Draft', detail: 'Open Wizard HP Calculation and find your Constitution modifier. Then apply the proposal. Leave Override Edits off for this exercise.' },
  ] },
  { id: 'configure-feature', title: 'Configure Rallying Signal', route: '/tutorial/creator', page: 'Species & Features', actions: [
    { icon: 'chevron', control: 'Rallying Signal', detail: 'Tap its row under Features to reveal the entry tools.' },
    { icon: 'tally', control: 'Uses', detail: 'On the Signal counter, set Total to 3 and Recovery to Long Rest.' },
    { icon: 'file', control: 'Notes', detail: 'In the existing note group, tap + Entry, enter a short reminder, and tap Save Entry.' },
  ] },
  { id: 'use-feature', title: 'Spend a Feature Use', route: '/tutorial/sheet', sheetPage: 'Features', actions: [
    { icon: 'chevron', control: 'Rallying Signal', detail: 'Tap its name on the Features tab to open the details.' },
    { icon: 'tally', control: 'Signal', detail: 'Mark one use as spent in its counter. Check that the remaining count drops by one, then close the details.' },
  ] },
  { id: 'cast-slot', title: 'Cast with a Spell Slot', route: '/tutorial/sheet', sheetPage: 'Spells', actions: [
    { icon: 'chevron', control: 'Signal Flare', detail: 'Tap the spell on the Spells tab. Under Casting Resource, select Signal Training · Spell Slots.' },
    { icon: 'wand', control: 'Cast', detail: 'Choose level 1 and tap Cast. Check that one slot was spent, then close the details.' },
  ] },
  { id: 'inspect-resource', title: 'Inspect the Resource Pool', route: '/tutorial/creator', page: 'Feature (Re-)Sources', actions: [
    { icon: 'chevron', control: 'Signal Charges · Signal Training', detail: 'Find Resources & Reminders and tap Signal Charges · Signal Training to expand it.' },
    { icon: 'tally', control: 'Signal Charges', detail: 'Check the counter, note, and Long Rest recovery. Keep Features and Spells enabled so you can see the same pool on both tabs.' },
  ] },
  { id: 'link-resource', title: 'Link the Pool to Signal Flare', route: '/tutorial/creator', page: 'Spells', actions: [
    { icon: 'chevron', control: 'Signal Flare', detail: 'Tap its row to reveal the entry tools.' },
    { icon: 'link', control: 'Resources → Link Resource', detail: 'Select Signal Charges and set Cost to 1. If the pool is already linked, edit the existing cost.' },
  ] },
  { id: 'cast-resource', title: 'Cast with Signal Charges', route: '/tutorial/sheet', sheetPage: 'Spells', actions: [
    { icon: 'chevron', control: 'Signal Flare', detail: 'Open the spell again. Under Casting Resource, choose Signal Training · Signal Charges.' },
    { icon: 'wand', control: 'Cast (1)', detail: 'Cast and check that one charge is spent. The spell slot count stays where it was after your previous cast.' },
  ] },
  { id: 'rest', title: 'Rest and Save', route: '/tutorial/sheet', sheetPage: 'Sheet', actions: [
    { icon: 'heart', control: 'Health', detail: 'On mobile, tap Health, enter 3, then tap Damage. On desktop, use the HP controls.' },
    { icon: 'moon', control: 'Rest → Long Rest', detail: 'On mobile, open Rest first. Select Long Rest and tap Apply Rest. Check the recovery report for HP, uses, resources, and slots.' },
    { icon: 'save', control: 'Save changes', detail: 'Tap the save icon to keep your practice progress. Finish Tutorial returns to the topics page, where Keep a Copy saves Rowan to Your Characters.' },
  ] },
];

export const tutorialTopics = [
  { id: 'basics', title: 'Creator & Character Sheet', entries: [
    ['Basic Info', 'Set name, base ability scores, background, HP, armor class, speed, senses, and hit dice. Stat Bonus Settings controls how configured bonuses contribute to the displayed totals.'],
    ['Proficiencies & Combat', 'Set skill, save, language, tool, weapon, and armor proficiencies. Add situational bonuses where applicable. Combat organizes the actions you want within reach.'],
    ['Playing the Sheet', 'Track HP, temporary HP, hit dice, inspiration, and your entries’ usage. Preview a Short or Long Rest to see what it changes, then Quick Save when ready. Notes and Sheet Settings manage session notes and visible sheet tabs.'],
  ] },
  { id: 'wizard', title: 'Class Wizard & Level-Ups', entries: [
    ['Classes and choices', 'Open Class Wizard after entering your scores. Order multiclass selections, set levels, and choose a subclass, species, or background when relevant. The first class affects starting HP and proficiencies.'],
    ['Review before applying', 'Check the proposed HP, proficiencies, features, spells, slots, and resources. Resolve the listed decisions or leave them for manual editing. Optional variants can be added manually in the Creator.'],
    ['Level up', 'Reopen the Wizard on your saved character, change the class level, and review the new proposal. Enabled sections update their wizard-managed entries. Override Edits replaces eligible manual values in the selected section. Apply updates your draft, then Save persists it.'],
  ] },
  { id: 'features', title: 'Features, Species & Background', entries: [
    ['Find or create an entry', 'Use Species & Features to add entries from your selected books or create a custom feature. Edit the background under Basic Info. Open a row to inspect its rules and configuration.'],
    ['Uses and notes', 'Set a fixed total or choose a supported calculation. Set when uses recover and add notes that should follow the entry to the sheet. Use spends a charge when a tracker or linked resource is configured.'],
    ['Stat bonuses', 'Configure stat bonuses on the entry. From Content is available when supported by the source. Use manual choices for your own values or No Bonus to remove the configuration. The Ability Scores section shows the base and total, and the sheet shows the formula on the score.'],
  ] },
  { id: 'resources', title: 'Feature (Re-)Sources', entries: [
    ['Sources and spell slots', 'Add a feature source and choose whether it is general, spellcasting, or both. Configure casting statistics and the slot levels, totals, and recovery for its slot group.'],
    ['Trackers and reminders', 'Add a resource to a source. Counter tracks spending, Note is a reminder, and Both combines them. Choose Features, Spells, or both for its display and set its recovery.'],
    ['Linking and spending', 'Open a feature or spell, use its resource link control, and set the cost. The list tag shows the link and cost. Use or Cast deducts the selected resource when enough remains. Use a resource for a shared pool and Uses for a charge specific to one entry.'],
  ] },
  { id: 'spells', title: 'Spells & Casting', entries: [
    ['Add and manage spells', 'Choose a casting source and use the book, level, ritual, and concentration filters to find spells. Prepared and Spellbook are separate statuses. Clear those statuses before removing a protected entry from its list.'],
    ['Configuring a spell', 'Open the spell in the Creator to inspect its rules and adjust available per-entry settings such as uses, notes, or a resource link. Spell slots belong to the casting source.'],
    ['Casting', 'Select a casting source, then a slot level or linked resource. The lower field shows remaining uses and Cast shows the resource cost. Cantrips can spend linked resources and do not spend spell slots.'],
  ] },
  { id: 'items', title: 'Items, Companions & Bastions', entries: [
    ['Inventory', 'Add items from the library or create custom ones. Set quantity, equip or attune where applicable, and use the entry’s available notes and usage settings. Try adding a rope and changing its quantity, or equip armor and compare the calculated AC in Basic Info.'],
    ['Companions', 'Add a creature or object, open its details, and use the available HP, notes, and use controls. Try reducing a companion’s HP and check that your own HP stays the same.'],
    ['Bastions', 'Configure a bastion and its entries in the Creator. Open the Bastions tab during play if it is enabled in Sheet Settings.'],
  ] },
  { id: 'library', title: 'Game Data, Library & Sharing', entries: [
    ['Game data', 'Install or update rules under Manage Game Data. Review the progress and any file warnings there. Homebrew and prerelease supplements can be added by link or file. Use the book filter to control which sources appear.'],
    ['Import and export', 'Import a JSON file from the character library. Share / Export downloads JSON or duplicates a character. Copy on a shared card creates your own independent character.'],
    ['Share codes and sync', 'Manage Access creates one-time codes and changes active permissions. View Only allows temporary sheet changes, Can Edit allows shared saves, and Import as New creates an independent copy. Use Reload Latest when a newer shared version is available.'],
  ] },
] as const;
