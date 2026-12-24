import type { ExportedCharacter, FeatureEntryFull, WizardOrigin } from '../models/character.model';
import type { PrefillValue } from './wizard-prefill';

const ranks = ['NONE', 'HALF', 'PROFICIENT', 'EXPERTISE'];

/** Reduce grants by their actual sheet identity, keeping every independent contributor. */
export function groupWizardGrants(values: PrefillValue[]) {
  const groups = new Map<string, PrefillValue>();
  for (const grant of values) {
    const key = JSON.stringify(grant.path);
    const previous = groups.get(key);
    const origins = new Map(previous?.origins?.map(origin => [origin.id, origin]));
    for (const origin of grant.origins ?? []) origins.set(origin.id, origin);
    const stronger = previous && (grant.path[2] === 'skills'
      ? ranks.indexOf(String(previous.value)) > ranks.indexOf(String(grant.value))
      : grant.path[1] === 'senses' && Number(previous.value) > Number(grant.value));
    const result = { ...(stronger ? previous : grant), origins: [...origins.values()] };
    if (result.origins.length) result.origin = [...new Set(result.origins.map(o => o.label))].join(', ');
    groups.set(key, result);
  }
  return [...groups.values()];
}

/** Preserve the instance identity, including notes, when a different owner supplies the same grant. */
export function sharedFeatureId(sheet: ExportedCharacter, key: string, fallback: string) {
  const matches = sheet.features?.filter(f => f.contentReference?.key === key && f.editorId
    && sheet.creatorWizard?.baseline.some(row => row.path[0] === 'features' && row.path[1] === f.editorId));
  return matches?.length === 1 ? matches[0].editorId! : fallback;
}

export function describeGrants(values: PrefillValue[], classes: WizardOrigin[], species?: WizardOrigin) {
  for (const entry of values) {
    if (entry.origins?.length) continue;
    const [kind, field] = entry.path;
    if (entry.scope === 'species' && species) entry.origins = [species];
    else if (kind === 'character' && ['maxHp','level'].includes(field)) entry.origins = classes;
    else {
      const feature = entry.value as FeatureEntryFull;
      const label = entry.origin || (kind === 'features' && feature.featureSourceName)
        || (kind === 'sources' && feature.name) || (kind === 'slots' && field);
      if (label) entry.origins = [{ id: JSON.stringify([kind, field, label]), kind: entry.scope, label }];
    }
  }
}
