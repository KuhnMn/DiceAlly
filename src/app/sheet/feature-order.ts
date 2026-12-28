import type { FeatureEntryFull } from '../models/character.model';
import { searchComparator } from '../search-ranking';
import type { CharacterHelpersService } from './character-helpers.service';

/** Keep the Creator and sheet in sync without reordering saved character data. */
export function sortFeatures(features: readonly FeatureEntryFull[], search: string, helpers: CharacterHelpersService) {
  const compare = searchComparator(search);
  return [...features].sort((a, b) =>
    compare(a.name, b.name)
    || helpers.featureTypeOrder(a) - helpers.featureTypeOrder(b)
    || helpers.featureLevel(a) - helpers.featureLevel(b)
    || a.name.localeCompare(b.name));
}

export function groupFeatures(sorted: readonly FeatureEntryFull[], search: string, helpers: CharacterHelpersService) {
  const groups = new Map<string, FeatureEntryFull[]>();
  for (const feature of sorted) {
    const type = helpers.featureTypeLabel(feature);
    const label = type === 'CLASS_FEATURE'
      ? `Class Features · Level ${helpers.featureLevel(feature)}`
      : type === 'FEAT'
        ? `Feats · ${feature.featEntity?.category?.trim() || 'Other'}`
        : `Optional Features · ${[...new Set(feature.optionalFeatureEntity?.featureType ?? [])].sort().join(', ') || 'Other'}`;
    const entries = groups.get(label) ?? [];
    entries.push(feature);
    groups.set(label, entries);
  }
  const compare = searchComparator(search);
  return [...groups].map(([label, features]) => ({ label, features }))
    .sort((a, b) => compare(a.features[0].name, b.features[0].name)
      || helpers.featureTypeOrder(a.features[0]) - helpers.featureTypeOrder(b.features[0])
      || a.label.localeCompare(b.label, undefined, { numeric: true }));
}
