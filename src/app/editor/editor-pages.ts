/** Shared labels for editor navigation and wizard handoffs. */
export const EDITOR_PAGES = ['Basic Info', 'Proficiencies & More', 'Sources & Spell Slots', 'Species & Features', 'Spells', 'Items', 'Companions', 'Bastions', 'Combat', 'Notes', 'Sheet Settings'] as const;
export type EditorPage = typeof EDITOR_PAGES[number];
