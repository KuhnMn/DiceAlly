export type JsonObject = { [key: string]: unknown };
export interface ContentSource {
  owner: string;
  repository: string;
  branch: string;
  directory: string;
}
// Synthetic repository for adapter fixtures. Never use as an application default.
export const DEFAULT_CONTENT_SOURCE: ContentSource = {
  owner: 'example', repository: 'fixture-rules', branch: 'main', directory: 'data',
};
export const ADAPTER_VERSION = 23;
export interface ContentLink {
  role: string;
  target: string;
  scope?: 'rule' | 'description' | 'catalog' | 'provenance';
  required?: boolean;
  status?: 'resolved' | 'missing' | 'ambiguous' | 'deferred';
  path?: string;
  reference?: string;
}
export interface ContentRecord {
  foundry?: JsonObject;
  key: string;
  kind: string;
  name: string;
  publication: string;
  file: string;
  data: JsonObject;
  species?: import('./species.model').SpeciesDefinition;
  classDefinition?: import('./class.model').ClassDefinition;
  characterOption?: import('./character-option.model').CharacterOptionDefinition;
  spellDefinition?: import('./spell.model').SpellDefinition;
  foundryCasts?: import('./foundry-item-casts').FoundryCast[];
  itemDefinition?: import('./item.model').ItemDefinition;
  monsterDefinition?: import('./monster.model').MonsterDefinition;
  referenceDefinition?: import('./reference-content.model').ReferenceDefinition;
  links: ContentLink[];
  derivation?: { operation: 'species' | 'subrace' | 'base-item' | 'item-group' | 'magicvariant'; inputs: ContentLink[]; version: number };
  /** Conflicting definitions inside one homebrew file remain separately selectable. */
  homebrewVariant?: { originalKey: string; number: number };
}
export interface ImportDiagnostic {
  severity: 'error' | 'warning';
  code?: 'schema-invalid' | 'schema-metadata' | 'unsupported-category';
  phase?: Exclude<ImportProgress['phase'], 'complete'>;
  /** JSON Pointer into the source document, distinct from a record's identity. */
  path?: string;
  schemaPath?: string;
  file: string;
  fileName?: string;
  record?: string;
  entryName?: string;
  message: string;
}
export interface ImportProgress {
  phase: 'resolve' | 'discover' | 'download' | 'read' | 'validate' | 'map' | 'copy-library'
    | 'inherit' | 'materialize' | 'link' | 'finalize' | 'complete';
  completed: number;
  total: number;
  unit?: 'files' | 'entries' | 'steps';
  step?: string;
  file?: string;
  bytes: number;
  records: number;
}
export interface ImportRevision {
  id: string;
  namespace: string;
  source: ContentSource;
  sourceIdentity: string;
  commit: string;
  adapterVersion: number;
  /** Exact reviewed schema dependency graph used for source validation. */
  schemaSnapshot?: string;
  createdAt: string;
  status: 'staging' | 'ready';
  files: string[];
  diagnostics: ImportDiagnostic[];
  metrics: { bytes: number; records: number; elapsedMs: number; mappedBytes: number };
  /** Publication index entries from this exact core commit, keyed by lowercase source ID. */
  publicationMetadata?: Record<string, import('./source-publication-import').PublicationMetadata>;
  /** Only explicitly selected files; raw definitions are retained for safe reimport/materialization. */
  homebrewFiles?: HomebrewFile[];
}
export type SupplementProfile = 'brew' | 'ua';
export interface HomebrewFile {
  /** Absent on older installed files, which use the homebrew schema. */
  profile?: SupplementProfile;
  id: string;
  name: string;
  url?: string;
  digest: string;
  importedAt: string;
  sources: string[];
  document: JsonObject;
}
export function object(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as JsonObject : undefined;
}
export function string(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}
export function normalize(value: string): string { return value.normalize('NFC').trim().toLowerCase(); }
export function validateSource(source: ContentSource): ContentSource {
  if (!/^[a-z\d-]+$/i.test(source.owner) || !/^[a-z\d._-]+$/i.test(source.repository)) {
    throw new Error('Enter a valid GitHub owner and repository name.');
  }
  const directory = source.directory.replace(/^\/+|\/+$/g, '');
  if (!source.branch.trim() || !directory || directory.split('/').some(p => !p || p === '.' || p === '..')) {
    throw new Error('Enter a branch and a relative data directory without traversal segments.');
  }
  return { ...source, branch: source.branch.trim(), directory };
}
export function sourceIdentity(source: ContentSource): string {
  return JSON.stringify(['github', normalize(source.owner), normalize(source.repository), source.directory]);
}
export function entityKey(kind: string, data: JsonObject): string {
  const publication = string(data['source'], kind === 'magicvariant' ? string(object(data['inherits'])?.['source']) : '');
  const name = ['itemType', 'itemProperty'].includes(kind) ? string(data['abbreviation'], string(data['name'])) : string(data['name'], string(data['abbreviation'], kind === 'subrace' ? string(data['raceName']) : ''));
  const parts: (string | number)[] = [kind, normalize(name), normalize(publication)];
  if (['classFeature', 'subclassFeature', 'subclass'].includes(kind)) {
    parts.push(normalize(string(data['className'])), normalize(string(data['classSource'])));
  }
  if (kind === 'subclassFeature') {
    parts.push(normalize(string(data['subclassShortName'])), normalize(string(data['subclassSource'])));
  }
  if (kind === 'classFeature' || kind === 'subclassFeature') parts.push(Number(data['level']));
  if (kind === 'subclass') parts.push(normalize(string(data['shortName'], string(data['name']))));
  if (kind === 'subrace') parts.push(normalize(string(data['raceName'])), normalize(string(data['raceSource'])));
  return JSON.stringify(parts);
}
