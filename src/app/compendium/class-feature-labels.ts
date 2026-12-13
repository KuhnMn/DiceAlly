import { ContentRecord, object } from '../content/content.model';

function hasFeatureChoice(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasFeatureChoice);
  const entry = object(value);
  if (!entry || ['table', 'tableGroup', 'quote'].includes(String(entry['type']))) return false;
  if (entry['type'] === 'options') {
    const count = entry['count'];
    return typeof count === 'number' && Number.isSafeInteger(count) && count > 0
      && Array.isArray(entry['entries']) && entry['entries'].length >= count;
  }
  return ['entries', 'items', 'entry'].some(field => hasFeatureChoice(entry[field]));
}

export function classFeatureLabels(record: ContentRecord): string[] {
  if (record.kind !== 'classFeature' && record.kind !== 'subclassFeature') return [];
  const labels: string[] = [];
  if (record.data['isClassFeatureVariant'] === true) labels.push('Optional Variant');
  if (record.kind === 'subclassFeature' && record.data['isGainAtNextFeatureLevel'] === true) {
    labels.push('Optional at Next Subclass Feature Level');
  }
  if (hasFeatureChoice(record.data['entries'])) labels.push('Feature Choice');
  return labels;
}
