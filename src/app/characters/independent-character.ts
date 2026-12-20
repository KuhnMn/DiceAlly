import { normalizeCharacterEditorIdentity } from '../editor/editor-identity';
import type { ExportedCharacter } from '../models/character.model';

export function independentCharacter(sheet: ExportedCharacter, id: string = crypto.randomUUID()): ExportedCharacter {
  if (!sheet.character) throw new Error('Character data is missing.');
  const copy = structuredClone(sheet);
  copy.character!.characterUuid = id;
  return normalizeCharacterEditorIdentity(copy);
}
