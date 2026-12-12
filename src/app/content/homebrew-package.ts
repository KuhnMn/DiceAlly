import { ContentCache } from './content-cache';
import { mapContent } from './content-adapter';
import { ContentRecord, HomebrewFile, ImportProgress, ImportRevision, JsonObject, SupplementProfile, object, string } from './content.model';
import { ContentSchemaError, validateHomebrewDocument, validatePrereleaseDocument } from './content-schema';

export const MAX_HOMEBREW_BYTES = 32 * 1024 * 1024;

async function digest(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

/** File identity is stable across updates; the separate digest identifies the selected contents. */
export async function readHomebrewFile(value: unknown, name: string, url?: string, profile: SupplementProfile = 'brew'): Promise<HomebrewFile> {
  const document = object(value);
  if (!document) throw new Error('Homebrew JSON must contain an object.');
  const serialized = JSON.stringify(document);
  if (new TextEncoder().encode(serialized).byteLength > MAX_HOMEBREW_BYTES) throw new Error('Homebrew files must be 32 MB or smaller.');
  await validateSupplementDocument(document, name, profile);
  const definitions = object(document['_meta'])?.['sources'];
  if (definitions !== undefined && !Array.isArray(definitions)) throw new Error('_meta.sources must be an array.');
  const sources = (definitions as unknown[] | undefined ?? []).map(source => string(object(source)?.['json']));
  if (sources.some(source => !source)) throw new Error('Every source in _meta.sources needs a json identifier.');
  if (new Set(sources).size !== sources.length) throw new Error('Duplicate source identifiers in _meta.sources.');
  return {
    id: await digest(url ?? name), name, url, sources, profile,
    digest: await digest(serialized), importedAt: new Date().toISOString(), document,
  };
}

function validateSupplementDocument(value: unknown, name: string, profile: SupplementProfile = 'brew') {
  return profile === 'ua' ? validatePrereleaseDocument(value, name) : validateHomebrewDocument(value, name);
}

/** Collections sometimes repeat an entity with supplementary metadata. Never guess between conflicting rules. */
function mergeCompatibleDefinitions(first: unknown, second: unknown, path = 'definition', field?: string): unknown {
  if (first === undefined) return structuredClone(second);
  if (second === undefined || JSON.stringify(first) === JSON.stringify(second)) return structuredClone(first);
  if (field === 'miscTags' && Array.isArray(first) && Array.isArray(second)) {
    const contained = (small: unknown[], large: unknown[]) => small.every(value => large.some(other => JSON.stringify(other) === JSON.stringify(value)));
    if (contained(first, second)) return structuredClone(second);
    if (contained(second, first)) return structuredClone(first);
  }
  const left = object(first); const right = object(second);
  if (left && right) return Object.fromEntries([...new Set([...Object.keys(left), ...Object.keys(right)])]
    .map(key => [key, mergeCompatibleDefinitions(left[key], right[key], `${path}.${key}`, key)]));
  throw new Error(`Conflicting duplicate homebrew values at ${path}.`);
}

/** Replay only explicitly installed files, using the same adapters as the core library. */
export async function stageHomebrewFiles(cache: ContentCache, revision: ImportRevision, files: HomebrewFile[], signal?: AbortSignal,
  progress?: (progress: ImportProgress) => void, bytes = 0) {
  revision.homebrewFiles = structuredClone(files);
  for (const [index, file] of files.entries()) {
    signal?.throwIfAborted();
    const path = `homebrew/${file.profile === 'ua' ? 'ua/' : ''}${file.id}.json`;
    const report = (phase: 'validate' | 'map', completed = index) =>
      progress?.({ phase, file: file.name, completed, total: files.length, unit: 'files', bytes, records: revision.metrics.records });
    report('validate');
    try {
      const warnings = await validateSupplementDocument(file.document, path, file.profile);
      revision.diagnostics.push(...warnings.map(issue => ({ ...issue, fileName: file.name })));
    } catch (error) {
      if (!(error instanceof ContentSchemaError)) throw error;
      throw new ContentSchemaError(error.diagnostics.map(issue => ({ ...issue, fileName: file.name })));
    }
    report('validate', index + 1);
    report('map');
    const mapped = mapContent(file.document, path);
    if (!mapped.records.length) throw new Error(`${file.name}: no supported content found.`);
    revision.diagnostics.push(...mapped.diagnostics.map(issue => ({ ...issue, fileName: file.name })));
    const groups = new Map<string, ContentRecord[]>();
    for (const record of mapped.records) {
      groups.set(record.key, [...groups.get(record.key) ?? [], record]);
    }
    const keys = [...groups.keys()];
    const checkIdentity = (key: string) => {
      const record = groups.get(key)![0];
      throw new Error(`${file.name}: duplicate content identity for ${record.name} (${record.publication}).`);
    };
    if (cache.firstExistingKey) {
      for (let start = 0; start < keys.length; start += 128) {
        signal?.throwIfAborted();
        const duplicate = await cache.firstExistingKey(revision.id, keys.slice(start, start + 128));
        if (duplicate !== undefined) checkIdentity(duplicate);
      }
    }
    const records: ContentRecord[] = [];
    for (const [key, group] of groups) {
      signal?.throwIfAborted();
      if (!cache.firstExistingKey && await cache.get(revision.id, key)) checkIdentity(key);
      let merged = group[0];
      try {
        for (const other of group.slice(1)) merged = {
          ...merged, data: mergeCompatibleDefinitions(merged.data, other.data, merged.name) as JsonObject,
        };
        records.push(merged);
        if (group.length > 1) revision.diagnostics.push({ severity: 'warning', file: path, fileName: file.name, record: key,
          message: `Merged compatible duplicate definition: ${merged.name} (${merged.publication}).` });
      } catch (error) {
        if (!(error instanceof Error) || !error.message.startsWith('Conflicting duplicate homebrew')) throw error;
        revision.diagnostics.push({ severity: 'warning', file: path, fileName: file.name, record: key,
          message: `${error.message} Retained ${group.length} labeled alternatives; references to the unqualified definition require manual selection.` });
        records.push(...group.map((record, index) => ({
          ...record, key: JSON.stringify(['homebrew-variant', file.id, key, index + 1]),
          name: `${record.name} (Alternative ${index + 1})`, homebrewVariant: { originalKey: key, number: index + 1 },
        })));
      }
    }
    for (let start = 0; start < records.length; start += 128) {
      signal?.throwIfAborted();
      await cache.put(revision.id, records.slice(start, start + 128));
    }
    revision.metrics.records += records.length;
    revision.files.push(path);
    const dependencies = object(object(file.document['_meta'])?.['dependencies']);
    for (const [kind, sources] of Object.entries(dependencies ?? {})) {
      revision.diagnostics.push({ severity: 'warning', file: path, fileName: file.name,
        message: `Declared ${kind} dependencies: ${JSON.stringify(sources)}. External files are not downloaded automatically.` });
    }
    report('map', index + 1);
  }
}
