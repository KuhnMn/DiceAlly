import type { ExportedCharacter } from '../models/character.model';
import { wizardEditorId } from './editor-identity';
import type { PrefillValue, WizardState } from './wizard-prefill';

/** Include disabled sections when their class disappears. The normal merge still checks
 * ownership, locks, surviving grants and references before removing anything. */
export function retiredClassPaths(sheet: ExportedCharacter, state: WizardState, identity: string, values: PrefillValue[]) {
  const removed = sheet.creatorWizard?.classes.filter(old => !state.classes.some(row => row.classKey === old.classKey)) ?? [];
  const paths = new Set<string>();
  if (!removed.length) return paths;
  const ids = new Set(removed.flatMap(row => [row.classKey, row.subclassKey].filter(Boolean)
    .map(key => wizardEditorId('source', identity, row.selectionId, key!))));
  const shared = wizardEditorId('shared-source', identity);
  if (!values.some(v => v.path[0] === 'sources' && v.path[1] === shared)) ids.add(shared);
  const sources = sheet.character?.featureSources ?? [];
  const names = new Set(sources.filter(s => s.editorId && ids.has(s.editorId)).map(s => s.name).filter(Boolean));
  for (const source of sources) if (!source.editorId || !ids.has(source.editorId)) names.delete(source.name);
  for (const id of ids) paths.add(JSON.stringify(['sources', id]));
  for (const [kind, entries] of [['features',sheet.features], ['spells',sheet.spells]] as const) {
    for (const entry of entries ?? []) {
      const owner = 'castingSourceName' in entry ? entry.castingSourceName : (entry as {featureSourceName?:string}).featureSourceName;
      if (owner && names.has(owner)) paths.add(JSON.stringify([kind, entry.editorId]));
    }
  }
  for (const pool of sheet.resources ?? []) if (ids.has(pool.sourceId)) paths.add(JSON.stringify(['resources', pool.id]));
  for (const {path} of sheet.creatorWizard?.baseline ?? []) {
    if (path[0] === 'slots' && names.has(path[1]) || path[0] === 'dice' &&
      !values.some(v => v.path[0] === 'dice' && v.path[1] === path[1])) paths.add(JSON.stringify(path));
  }
  return paths;
}
