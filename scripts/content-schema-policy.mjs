import { isDeepStrictEqual } from 'node:util';
import path from 'node:path';

// Each group describes a consumer guarantee. Field names are the reviewed policy,
// while types, enum values and array constraints come from the pinned schemas.
export const SOURCE_COMPATIBILITY = {
  prerequisites: {
    fields: ['campaign', 'membership'],
    reason: 'Rendered verbatim. These labels do not drive character rules.',
  },
  importMetadata: {
    spell: [
      { mode: 'unknown-tags', fields: ['areaTags', 'miscTags'],
        reason: 'Filters and spell summaries can use known text tags and tolerate new ones.' },
    ],
    monster: [
      { mode: 'unknown-tags', fields: ['environment'],
        reason: 'New environment labels can be kept for display. The field must remain a list of strings.' },
      { mode: 'unused-tags', fields: [
        'actionTags', 'damageTags', 'damageTagsSpell', 'damageTagsLegendary',
        'conditionInflict', 'conditionInflictSpell', 'conditionInflictLegendary',
        'savingThrowForced', 'savingThrowForcedSpell', 'savingThrowForcedLegendary',
        'languageTags', 'miscTags', 'senseTags', 'spellcastingTags', 'traitTags',
      ], reason: 'These monster indexes are not used by Dice Ally for rules or display.' },
    ],
    item: [
      { mode: 'unknown-tags', fields: ['miscTags'],
        reason: 'Item miscellaneous tags are descriptive. Keep the text-list structure for homebrew duplicate reconciliation.' },
    ],
  },
};

const annotations = new Set(['description', 'markdownDescription', 'examples', 'title', '$comment']);
function hasOnly(schema, keywords) {
  return schema && typeof schema === 'object'
    && Object.keys(schema).every(key => annotations.has(key) || keywords.includes(key));
}

function resolve(schemas, file, schema, depth = 0) {
  if (!schema?.$ref) return { file, schema };
  if (depth >= 8 || !hasOnly(schema, ['$ref'])) throw new Error(`Unsupported compatibility schema reference: ${file} ${schema.$ref}`);
  const [target, pointer] = schema.$ref.split('#');
  const next = target ? path.posix.normalize(path.posix.join(path.posix.dirname(file), target)) : file;
  const resolved = pointer ? pointer.slice(1).split('/').reduce((value, key) =>
    value?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], schemas.get(next)) : schemas.get(next);
  if (!resolved) throw new Error(`Missing compatibility schema target: ${next}#${pointer ?? ''}`);
  return resolve(schemas, next, resolved, depth + 1);
}

function readTags(schemas, declaration, field, location) {
  const { file, schema: record } = declaration;
  if (!hasOnly(record, ['type', 'properties', 'required', 'additionalProperties'])
    || record.type !== 'object' || record.required?.includes(field)) {
    throw new Error(`Import policy requires an optional field on a plain record: ${location}`);
  }
  const { file: listFile, schema: tags } = resolve(schemas, file, record.properties?.[field]);
  if (!hasOnly(tags, ['type', 'items', 'uniqueItems', 'minItems']) || tags.type !== 'array'
    || ![undefined, 0, 1].includes(tags.minItems)) {
    throw new Error(`Import policy requires a simple optional tag list: ${location}`);
  }
  const { schema: item } = resolve(schemas, listFile, tags.items);
  if (!hasOnly(item, ['type', 'enum']) || (item.type !== 'string' && (item.type !== undefined || !item.enum))
    || (item.enum && !item.enum.every(value => typeof value === 'string'))) {
    throw new Error(`Import policy requires text tags: ${location}`);
  }
  return { allowed: item.enum ?? null, unique: tags.uniqueItems === true, minimum: tags.minItems ?? 0 };
}

/** Compile the same reviewed policy for each profile without modifying the strict validators. */
export function compileImportMetadataPolicy(schemas, kindSchemas, profile, policy = SOURCE_COMPATIBILITY.importMetadata) {
  return Object.fromEntries(Object.entries(policy).map(([kind, groups]) => {
    const root = profile === 'site' ? kindSchemas[kind] : 'homebrew.json';
    const { file, schema: list } = resolve(schemas, root, schemas.get(root)?.properties?.[kind]);
    const { file: recordFile, schema: record } = resolve(schemas, file, list?.items);
    if (list?.type !== 'array' || !record || (record.anyOf && !hasOnly(record, ['anyOf']))) {
      throw new Error(`Missing or unsupported import policy category: ${profile}/${kind}`);
    }
    const entries = Object.create(null);
    for (const { fields, mode, reason } of groups) {
      if (!reason || !['unknown-tags', 'unused-tags'].includes(mode)) throw new Error(`Invalid import policy: ${profile}/${kind}`);
      for (const field of fields) {
        const location = `${profile}/${kind}/${field}`;
        if (Object.hasOwn(entries, field)) throw new Error(`Duplicate import policy: ${location}`);
        const shapes = (record.anyOf ?? [record]).map(branch =>
          readTags(schemas, resolve(schemas, recordFile, branch), field, location));
        if (!shapes.length || !shapes.every(shape => isDeepStrictEqual(shape, shapes[0]))) {
          throw new Error(`Import policy requires matching field constraints across alternatives: ${location}`);
        }
        entries[field] = { mode, ...shapes[0] };
      }
    }
    return [kind, entries];
  }));
}
