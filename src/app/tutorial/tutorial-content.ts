import type { EditorPage } from '../editor/editor-pages';

interface TutorialStep {
  title: string;
  instruction: string;
  route: string;
  page?: EditorPage;
  sheetPage?: string;
}

export const tutorialSteps: readonly TutorialStep[] = [
  { title: 'Find Your Rules', instruction: 'Open Manage Game Data to install your rules and check which books are enabled. In the Compendium, open an entry and check its source.', route: '/content' },
  { title: 'Set Your Base Scores', instruction: 'On Basic Info, enter a name and change Constitution. The Class Wizard uses the current modifier in its HP preview.', route: '/tutorial/creator', page: 'Basic Info' },
  { title: 'Try the Class Wizard', instruction: 'Open Class Wizard and choose a class and level from your installed books. Resolve the open choices, review the proposal, then apply it. You can continue with the prefilled example if you have no books installed.', route: '/tutorial/creator', page: 'Basic Info' },
  { title: 'Configure a Feature', instruction: 'Open Rallying Signal. Change its Uses or recovery, then add a note. On the sheet, open Features and spend one use.', route: '/tutorial/creator', page: 'Species & Features', sheetPage: 'Features' },
  { title: 'Cast a Spell', instruction: 'Review Signal Flare on the Spells page. Save and View, open the spell, select Spell Slots in its casting controls, and cast it. Watch the slot tracker change.', route: '/tutorial/creator', page: 'Spells', sheetPage: 'Spells' },
  { title: 'Link a Resource', instruction: 'Open Feature (Re-)Sources and inspect Signal Charges. Give Rallying Signal or Signal Flare a resource link and set its cost. On the sheet, choose the linked resource when using the feature or casting the spell.', route: '/tutorial/creator', page: 'Feature (Re-)Sources', sheetPage: 'Features' },
  { title: 'Rest and Save', instruction: 'Change HP and take a Long Rest. Check which uses, resources, and spell slots recovered. Quick Save keeps this practice session. Keep a Copy adds a separate character to your library.', route: '/tutorial/sheet', sheetPage: 'Sheet' },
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
