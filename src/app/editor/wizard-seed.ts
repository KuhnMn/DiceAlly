import { ContentRecord, normalize } from '../content/content.model';
import { ExportedCharacter } from '../models/character.model';
import type { WizardState } from './wizard-prefill';

export function seedWizardIdentity(sheet: ExportedCharacter, state: WizardState, records: ReadonlyMap<string, ContentRecord>, lists: () => string[]) {
  if (sheet.classes !== undefined) {
    const saved = [...state.classes];
    state.classes = sheet.classes.filter(row => !row.custom && row.classKey).map(row => {
      const position = saved.findIndex(selection => selection.classKey === row.classKey);
      const previous = position >= 0 ? saved.splice(position, 1)[0] : undefined;
      const record = records.get(row.classKey!);
      return {
        ...(previous ?? {
          selectionId: crypto.randomUUID(),
          spellList: record && lists().includes(record.name) ? record.name : '',
          useSpellbook: normalize(record?.name ?? '') === 'wizard',
        }),
        classKey: row.classKey!, subclassKey: row.subclassKey, level: row.level,
      };
    });
  }
  state.speciesKey = sheet.species?.contentReference?.key;
  state.backgroundKey = sheet.background?.contentReference?.key;
  state.customBackgroundName = sheet.background && !state.backgroundKey ? sheet.background.name : undefined;
}
