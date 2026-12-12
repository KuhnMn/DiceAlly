import { ImportDiagnostic, object } from './content.model';

interface TagPolicy {
  mode: 'unknown-tags' | 'unused-tags';
  allowed: readonly string[] | null;
  minimum: number;
  unique: boolean;
}

export type MetadataPolicy = Readonly<Record<string, Readonly<Record<string, TagPolicy>>>>;

/** Prepare one temporary projection. The original source is still used for mapping and storage. */
export function metadataWarningCandidate(value: unknown, file: string, policy: MetadataPolicy) {
  const root = object(value);
  if (!root) return null;
  const diagnostics: ImportDiagnostic[] = [];
  const projection = { ...root };

  for (const [kind, fields] of Object.entries(policy)) {
    const records = root[kind];
    if (!Array.isArray(records)) continue;
    const rules = Object.entries(fields).map(([field, rule]) => ({
      field, rule, allowed: rule.allowed && new Set(rule.allowed),
    }));
    projection[kind] = records.map((value, index) => {
      const record = object(value);
      if (!record) return value;
      let projected: typeof record | undefined;

      for (const { field, rule, allowed } of rules) {
        if (!Object.hasOwn(record, field)) continue;
        const tags: unknown = record[field];
        let retained: string[] | undefined;
        let message: string;
        if (!Array.isArray(tags) || !tags.every((tag): tag is string => typeof tag === 'string')) {
          if (rule.mode !== 'unused-tags') continue;
          message = `Invalid optional ${field}. Expected a list of text tags. The original value is kept but not used by Dice Ally.`;
        } else {
          if (!allowed || tags.length < rule.minimum || (rule.unique && new Set(tags).size !== tags.length)) continue;
          const unknown = [...new Set(tags.filter(tag => !allowed.has(tag)))];
          if (!unknown.length) continue;
          retained = tags.filter(tag => allowed.has(tag));
          const sample = unknown.slice(0, 5).map(tag => JSON.stringify(tag)).join(', ');
          const extra = unknown.length > 5 ? ` (+${unknown.length - 5} more)` : '';
          message = `Unknown optional ${field}: ${sample}${extra}. Stored unchanged; unrecognized tags are not interpreted.`;
        }
        projected ??= { ...record };
        if (retained && retained.length >= rule.minimum) projected[field] = retained;
        else delete projected[field];
        diagnostics.push({
          severity: 'warning', code: 'schema-metadata', phase: 'validate', file,
          path: `/${kind}/${index}/${field}`,
          entryName: typeof record['name'] === 'string' ? record['name'] : undefined,
          message,
        });
      }
      return projected ?? value;
    });
  }
  return diagnostics.length ? { value: projection, diagnostics } : null;
}
