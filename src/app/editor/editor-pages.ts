/** Shared labels for editor navigation and wizard handoffs. */
export const EDITOR_PAGES = ['Basic Info', 'Proficiencies & More', 'Sources & Spell Slots', 'Species & Features', 'Spells', 'Items', 'Companions', 'Bastions', 'Combat', 'Notes', 'Sheet Settings'] as const;
export type EditorPage = typeof EDITOR_PAGES[number];

/** One screenful plus room to scroll while the next block renders. */
export const EDITOR_ROW_BATCH = 30;
