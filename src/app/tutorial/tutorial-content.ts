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
  sheetPage?: 'Sheet' | 'Features' | 'Spells' | 'Combat';
  actions: readonly TutorialAction[];
}

export const tutorialSteps: readonly TutorialStep[] = [
  { id: 'scores', title: 'Set Your Base Scores', route: '/tutorial/creator', page: 'Basic Info', actions: [
    { icon: 'edit', control: 'Character Name', detail: 'Keep Rowan or enter another name.' },
    { icon: 'plus', control: 'Constitution', detail: 'In Ability Scores, enter 16 in the Constitution field. Check that the modifier changes to +3.' },
  ] },
  { id: 'wizard', title: 'Try the Class Wizard', route: '/tutorial/creator', page: 'Basic Info', actions: [
    { icon: 'wand', control: 'Class Wizard', detail: 'Tap Wizard in the Creator toolbar. Check that Base Stats shows Constitution 16. Under Classes & Species, choose a class and set Level to 1.' },
    { icon: 'list', control: 'Choices', detail: 'Make the selections shown for your class. If you have no rules installed, close the wizard and continue with Rowan’s example entries.' },
    { icon: 'check', control: 'Review → Apply to Draft', detail: 'Open Wizard HP Calculation and find your Constitution modifier. Then apply the proposal.' },
  ] },
  { id: 'configure-feature', title: 'Configure Rallying Signal', route: '/tutorial/creator', page: 'Species & Features', actions: [
    { icon: 'chevron', control: 'Rallying Signal', detail: 'Tap its row under Features to reveal the entry tools.' },
    { icon: 'tally', control: 'Uses', detail: 'Open the Signal tracker if collapsed. Set Maximum to 3 and Recovery to Long Rest.' },
    { icon: 'file', control: 'Notes', detail: 'Expand the Notes group if needed. Tap Add entry, type a reminder, then tap Save entry.' },
  ] },
  { id: 'use-feature', title: 'Spend a Feature Use', route: '/tutorial/sheet', sheetPage: 'Features', actions: [
    { icon: 'chevron', control: 'Rallying Signal', detail: 'Tap its name on the Features tab to open the details.' },
    { icon: 'tally', control: 'Signal', detail: 'Mark one use as spent in its counter. Check that the remaining count drops by one, then close the details.' },
  ] },
  { id: 'cast-slot', title: 'Cast with a Spell Slot', route: '/tutorial/sheet', sheetPage: 'Spells', actions: [
    { icon: 'chevron', control: 'Signal Flare', detail: 'Tap the spell on the Spells tab. Under Casting Resource, select Signal Training · Spell Slots.' },
    { icon: 'wand', control: 'Cast', detail: 'Choose level 1 and tap Cast. Check that one slot was spent, then close the details.' },
  ] },
  { id: 'inspect-resource', title: 'Inspect the Resource Pool', route: '/tutorial/creator', page: 'Sources & Spell Slots', actions: [
    { icon: 'chevron', control: 'Signal Charges · Signal Training', detail: 'Open Signal Training, choose Resources, then expand Signal Charges.' },
    { icon: 'tally', control: 'Signal Charges', detail: 'Check the counter, note, and Long Rest recovery. Keep Features and Spells enabled so you can see the same pool on both tabs.' },
  ] },
  { id: 'link-resource', title: 'Link the Pool to Signal Flare', route: '/tutorial/creator', page: 'Spells', actions: [
    { icon: 'chevron', control: 'Signal Flare', detail: 'Tap its row to reveal the entry tools.' },
    { icon: 'link', control: 'Resources → Link Resource', detail: 'Select Signal Charges and set Cost per use to 1. If it is already linked, edit the existing cost.' },
  ] },
  { id: 'cast-resource', title: 'Cast with Signal Charges', route: '/tutorial/sheet', sheetPage: 'Spells', actions: [
    { icon: 'chevron', control: 'Signal Flare', detail: 'Open the spell again. Under Casting Resource, choose Signal Training · Signal Charges.' },
    { icon: 'wand', control: 'Cast (1)', detail: 'Cast and check that one charge is spent. The spell slot count stays where it was after your previous cast.' },
  ] },
  { id: 'background-bonus', title: 'Add a Background Bonus', route: '/tutorial/creator', page: 'Basic Info', actions: [
    { icon: 'book', control: 'Background', detail: 'Keep your current background or enter Trail Guide as a custom name. Under Stat Bonus Settings, keep Use Feature Stat Bonuses set to Yes.' },
    { icon: 'stat-bonus', control: 'Stat Bonuses', detail: 'Open this tool below the background name. Set Bonus Type to +2 and +1 to two abilities. Choose Constitution for +2 and Wisdom for +1.' },
  ] },
  { id: 'feat-bonus', title: 'Add a Feat Bonus', route: '/tutorial/creator', page: 'Species & Features', actions: [
    { icon: 'list', control: 'Feats', detail: 'Switch from Class Features to Feats, then expand Trail Training with the arrow on its row.' },
    { icon: 'stat-bonus', control: 'Stat Bonuses', detail: 'Set Bonus Type to +2 to one ability and choose Intelligence. Keep the suggested maximum score. Look for the sparkle icon beside Trail Training.' },
  ] },
  { id: 'check-bonuses', title: 'Check the Ability Score Formula', route: '/tutorial/sheet', sheetPage: 'Sheet', actions: [
    { icon: 'info', control: 'Constitution', detail: 'Tap the score on mobile or hover over it on desktop. The formula shows the base score and the bonus from your background.' },
    { icon: 'info', control: 'Intelligence', detail: 'Check this score the same way to see the contribution from Trail Training.' },
  ] },
  { id: 'bookmark-combat', title: 'Bookmark a Combat Action', route: '/tutorial/creator', page: 'Species & Features', actions: [
    { icon: 'chevron', control: 'Class Features → Rallying Signal', detail: 'Switch to Class Features if needed. Use the arrow on Rallying Signal to show its entry tools.' },
    { icon: 'swords', control: 'Combat', detail: 'Tap Combat to prefill a reminder. Choose an Action Type, review the effect text, then tap Save Combat Entry. If it is already bookmarked, continue to the sheet.' },
  ] },
  { id: 'review-combat', title: 'Find Your Action in Combat', route: '/tutorial/sheet', sheetPage: 'Combat', actions: [
    { icon: 'swords', control: 'Rallying Signal', detail: 'Find the reminder under its action type. Use the linked feature to see its rules and track any uses there.' },
  ] },
  { id: 'rest', title: 'Rest and Save', route: '/tutorial/sheet', sheetPage: 'Sheet', actions: [
    { icon: 'heart', control: 'Health', detail: 'On mobile, tap Health, enter 3, then tap Damage. On desktop, use the HP controls.' },
    { icon: 'moon', control: 'Rest → Long Rest', detail: 'On mobile, open Rest first. Select Long Rest and tap Apply Rest. Check the recovery report for HP, uses, resources, and slots.' },
    { icon: 'save', control: 'Save changes', detail: 'Tap the save icon to keep your practice progress. Finish Tutorial returns to the topics page, where Keep a Copy saves Rowan to Your Characters.' },
  ] },
];

export const tutorialTopics = [
  { id: 'basics', title: 'Creator & Character Sheet', entries: [
    ['Character overview', 'Tap the current page on mobile or Overview beside Class Wizard on desktop. On desktop, switch pages with the icon tabs above the form or the index on the left on wide screens. Pages shows your entries. Values explains calculations and compares tracked wizard suggestions. Review links to optional next steps. Find page help beside the title on desktop or the page menu on mobile.'],
    ['Unsaved changes', 'Open Character overview → Review to compare the draft with your last save or the starting character. Expand Unsaved changes to see changed values and list counts. Edited means a section changed without a change in count. Saving starts a new comparison.'],
    ['Where values come from', 'Level follows the classes you enter. Set Armor Class manually or turn on automatic calculation to use equipment and defense settings. A temporary sheet override can change what you see during play. Check Values for the base and override.'],
    ['Basic Info', 'Enter a name and open a section to edit its values. Open Class, Level & HP for class and health settings. Stat Bonus Settings controls how configured bonuses contribute to the displayed totals.'],
    ['Proficiencies & Combat', 'Open Skills and choose Trained to see half, full, and expert proficiencies. Choose All to train another skill. Add situational bonuses where applicable. Combat organizes the actions you want within reach.'],
    ['Playing the Sheet', 'Track HP, temporary HP, hit dice, inspiration, and your entries’ usage. Preview a Short or Long Rest to see what it changes, then Quick Save when ready. Notes and Sheet Settings manage session notes and visible sheet tabs.'],
  ] },
  { id: 'wizard', title: 'Class Wizard & Level-Ups', entries: [
    ['Create a character', 'On Characters, select Create Character. Guided Setup opens the Class Wizard once your game data is installed. Manual Setup opens a blank sheet. You can open Wizard from the Creator toolbar at any time.'],
    ['Classes and choices', 'Enter or verify your Base Stats in the Class Wizard. Order multiclass selections, set levels, and choose a subclass, species, or background when relevant. The first class affects starting HP and proficiencies.'],
    ['Review before applying', 'Check the proposed HP, proficiencies, features, spells, slots, and resources. Resolve the listed decisions or leave them for manual editing. Optional variants can be added manually in the Creator.'],
    ['Proficiency choices', 'A small label beside an option shows where you already have that proficiency. Manual means it is on your sheet. A source name shows another wizard choice or a fixed grant. Pick the same skill in two separate choices to gain expertise. A star marks the second pick.'],
    ['Feat choices', 'In Choices, look for your class and level. For Ability Score Improvement, select that feat or another you qualify for. Suggested categories appear first, including Origin and Dragonmark for custom backgrounds. You can choose other feat categories if your campaign allows them. Choose Link Existing to use a feat already on your sheet. Check prerequisites yourself. Character Review lists unfinished picks after you apply.'],
    ['Stat bonuses', 'When Use Feature Stat Bonuses is on, open Stat Bonuses in Choices to allocate background and feat bonuses. For a custom background, expand its row and choose a Bonus Type. Fixed bonuses apply automatically. Review shows the totals used for HP and spell uses. You can leave unfinished bonuses for Basic Info.'],
    ['Extra HP per level', 'In Choices, expand HP per Level and select Extra HP per Level to enter a bonus. This includes earlier levels across classes. Check Wizard HP Calculation in Review. Manual maximum HP stays protected until you allow updates beside Max HP.'],
    ['What happens to HP?', 'Changing Constitution updates your modifier. Your Max HP stays editable until you apply a new HP proposal or enter a value yourself. Open Wizard HP Calculation during Review to see the breakdown.'],
    ['Reading wizard labels', 'Matches wizard means your value equals the last tracked suggestion. Differs from wizard means it has changed. Kept by wizard means an existing value was protected. Editable base appears when there is no comparison. Check Values for other tracked entries.'],
    ['Level up', 'Reopen the Wizard on your saved character, change the class level, and review the new proposal. Enabled sections update their wizard-managed entries. Use the icon beside a value in the Creator to allow wizard updates. Missing entries are filled again. Apply updates your draft, then Save persists it.'],
  ] },
  { id: 'features', title: 'Features, Species & Background', entries: [
    ['Find or create an entry', 'Use Species & Features to add entries from your selected books or create a custom feature. Edit the background under Basic Info. Open a row to inspect its rules and configuration.'],
    ['Uses and notes', 'Under Uses, tap Add tracker. Name it, choose how to calculate the limit and set Recovery. Tap the tracker name to collapse it and see the spent count. Under Notes, tap Add group, then Add entry. Editable on sheet lets you change the notes during play.'],
    ['Stat bonuses', 'Configure stat bonuses on the entry. From Content is available when supported by the source. Use manual choices for your own values or No Bonus to remove the configuration. The Ability Scores section shows the base and total, and the sheet shows the formula on the score.'],
  ] },
  { id: 'bonuses', title: 'Stat Bonuses from Backgrounds & Feats', entries: [
    ['Background allocation', 'Under Basic Info, open Stat Bonuses below the background. Use From Content if the imported background provides bonus data. For a manual allocation, choose +1 to three abilities or +2 and +1 to two distinct abilities.'],
    ['Feat allocation and limits', 'Under Species & Features → Feats, open a feat and select Stat Bonuses. Use the content configuration or a manual bonus with a maximum score. No bonus clears the configuration for that entry.'],
    ['Check the result', 'Keep Use Feature Stat Bonuses enabled under Basic Info. Compare the base and total in the Creator, then tap or hover over an ability score on the sheet to see its formula.'],
  ] },
  { id: 'combat', title: 'Combat Actions', entries: [
    ['Bookmark an entry', 'Open a feature, spell, item, or companion in the Creator and tap the swords icon marked Combat. Review the suggested action type, range, attack or save, and effect. Save Combat Entry adds a linked reminder.'],
    ['Create or refresh a reminder', 'In the Creator’s Combat tab, use Add Custom Entry for an independent action. For linked entries, review changes with Update when source values change, and choose which suggested values to apply.'],
    ['Use the Combat tab', 'Find the reminder under its action type in the sheet. Use its original entry to track spending. Removing a Combat reminder keeps its source.'],
  ] },
  { id: 'resources', title: 'Sources & Spell Slots', entries: [
    ['Sources and spell slots', 'Add a feature source and choose whether it is general, spellcasting, or both. Open the source to edit Settings or Resources. Spellcasting sources also have a Spell Slots tab for levels, totals, and recovery.'],
    ['Trackers and reminders', 'Add a resource to a source. Counter tracks spending, Note is a reminder, and Both combines them. Choose Features, Spells, or both for its display and set its recovery.'],
    ['Linking and spending', 'Open a feature or spell, tap Resources, then Link Resource. Set Cost per use or enable Variable cost and enter a minimum and maximum. The list tag shows the cost or range. Choose the amount on your sheet before tapping Use or Cast. Use or Cast deducts the selected resource when enough remains. Use a resource for a shared pool and Uses for a charge specific to one entry.'],
  ] },
  { id: 'spells', title: 'Spells & Casting', entries: [
    ['Build your spell list', 'Choose Add to Spell List, select a casting source and add spells from the catalog. Available spells shows the spells already on your list that match your search and filters.'],
    ['Prepare spells and manage your spellbook', 'Use the clipboard beside a spell to prepare or unprepare it. The book adds it to or removes it from your spellbook when the source uses one. These choices are independent. Clear both before removing a spell from your list.'],
    ['Configuring a spell', 'Open the spell in the Creator to inspect its rules and adjust available per-entry settings such as uses, notes, or a resource link. Spell slots belong to the casting source.'],
    ['Casting', 'Select a casting source, then a slot level or linked resource. The lower field shows remaining uses and Cast shows the resource cost. Cantrips can spend linked resources and do not spend spell slots.'],
  ] },
  { id: 'items', title: 'Items, Companions & Bastions', entries: [
    ['Inventory', 'Add items from the library or create custom ones. Set quantity, equip or attune where applicable, and use the entry’s available notes and usage settings. Try adding a rope and changing its quantity, or equip armor and compare the calculated AC in Basic Info.'],
    ['Companions', 'Add a creature or object, open its details, and use the available HP, notes, and use controls. Try reducing a companion’s HP and check that your own HP stays the same.'],
    ['Bastions', 'Configure a bastion and its entries in the Creator. Open the Bastions tab during play if it is enabled in Sheet Settings.'],
  ] },
  { id: 'library', title: 'Game Data, Library & Sharing', entries: [
    ['Game data', 'Open the Game Data tab to install or update rules. Review the progress and any file warnings there. Homebrew and prerelease supplements can be added by link or file. Use the book filter to control which sources appear.'],
    ['Import and export', 'Import a JSON file from the character library. Share / Export downloads JSON or duplicates a character. Copy on a shared card creates your own independent character.'],
    ['Share codes and sync', 'Manage Access creates one-time codes and changes active permissions. View Only allows temporary sheet changes, Can Edit allows shared saves, and Import as New creates an independent copy. Select the sharing status for details and manual reload. When a new version appears, choose Reload or keep your current changes.'],
  ] },
] as const;
