import { loadWithRetry } from '../loading/lazy-load';
import { REFERENCE_VALIDATORS } from './generated/reference-registry';
import type { ReferenceKind } from './reference-content.model';
import type { SchemaValidator } from './generated/site-validators.mjs';
import type { SiteSourceByKind } from './generated/site-source';
import { ImportDiagnostic, object } from './content.model';
import type { ErrorObject } from 'ajv';
import { CORE_FILE_VALIDATORS } from './generated/schema-registry';
import { metadataWarningCandidate } from './content-metadata-warnings';
import { IMPORT_METADATA_POLICY } from './generated/import-metadata-policy';

export type SourceKind = keyof SiteSourceByKind;
export type SchemaProfile = 'site' | 'brew' | 'ua';

/** Static routes, never a list of validators to try until one accepts the data. */
const CORE_SCHEMAS: Readonly<Record<string, string>> = CORE_FILE_VALIDATORS;

export function coreSchemaName(file: string): string {
  const exact = CORE_SCHEMAS[file];
  if (exact) return exact;
  if (/^class\/[^/]+\.json$/.test(file)) return 'class_class';
  if (/^spells\/[^/]+\.json$/.test(file)) return 'spells_spells';
  if (/^bestiary\/[^/]+\.json$/.test(file)) return 'bestiary_bestiary';
  throw new Error(`No pinned content schema is registered for ${file}.`);
}

type Validators = Record<string, SchemaValidator>;
const profiles: Partial<Record<SchemaProfile, Promise<Validators>>> = {};
async function validators(profile: SchemaProfile): Promise<Validators> {
  // The schema compiler is build-time only; load only the selected profile.
  return profiles[profile] ??= loadWithRetry<Validators>(() => profile === 'site'
    ? import('./generated/site-validators.mjs') : profile === 'ua'
      ? import('./generated/ua-validators.mjs') : import('./generated/brew-validators.mjs'),
    profile === 'site' ? 'generated_tables' : 'homebrew')
    .catch(error => { delete profiles[profile]; throw error; });
}

export class ContentSchemaError extends Error {
  constructor(readonly diagnostics: ImportDiagnostic[]) {
    const first = diagnostics.find(issue => issue.severity === 'error') ?? diagnostics[0];
    super(`Content validation failed for ${first.fileName ?? first.file} at ${first.path || '/'}: ${first.message}`);
  }
}

function schemaDiagnostic(file: string, value: unknown, error: ErrorObject): ImportDiagnostic {
  const property = error.keyword === 'required' ? error.params['missingProperty']
    : error.keyword === 'additionalProperties' ? error.params['additionalProperty'] : undefined;
  const path = typeof property === 'string'
    ? error.instancePath + '/' + property.replaceAll('~', '~0').replaceAll('/', '~1')
    : error.instancePath;
  let node: unknown = value;
  let entryName: string | undefined;
  for (const token of path.split('/').slice(1)) {
    const key = token.replaceAll('~1', '/').replaceAll('~0', '~');
    const parent = object(node);
    if (typeof parent?.['name'] === 'string') entryName ??= parent['name'];
    node = Array.isArray(node) ? node[Number(key)] : parent && Object.hasOwn(parent, key) ? parent[key] : undefined;
  }
  const found = node === null ? 'null' : Array.isArray(node) ? 'a list' : typeof node;
  const message = error.keyword === 'required' ? 'A required field is missing.'
    : error.keyword === 'additionalProperties' ? 'This field is not supported by the installed schema.'
    : error.keyword === 'type' ? `Expected ${error.params['type']}. Found ${found}.`
    : error.keyword === 'enum' && typeof node === 'string'
      ? `This value is not supported by the installed schema: ${JSON.stringify(node.slice(0, 100))}.`
      : error.message ?? error.keyword;
  return { severity: 'error', code: 'schema-invalid', phase: 'validate', file, path, schemaPath: error.schemaPath, entryName, message };
}

async function validate(value: unknown, file: string, profile: SchemaProfile, name: string, allowMetadataWarnings = false): Promise<ImportDiagnostic[]> {
  const validate = (await validators(profile))[name];
  if (!validate) throw new Error(`Missing generated validator ${profile}/${name}.`);
  if (validate(value)) return [];
  const projection = allowMetadataWarnings ? metadataWarningCandidate(value, file, IMPORT_METADATA_POLICY[profile]) : null;
  if (projection && validate(projection.value)) return projection.diagnostics;
  const errors = (validate.errors ?? []).map(error => schemaDiagnostic(file, projection?.value ?? value, error));
  throw new ContentSchemaError([...(projection?.diagnostics ?? []), ...errors]);
}

/** Return nonblocking metadata warnings; never modify source input or relax rule/shape errors. */
export async function validateCoreDocument(value: unknown, file: string): Promise<ImportDiagnostic[]> {
  return validate(value, file, 'site', coreSchemaName(file), true);
}

export async function validateHomebrewDocument(value: unknown, file: string): Promise<ImportDiagnostic[]> {
  return validate(value, file, 'brew', 'homebrew', true);
}

export async function validatePrereleaseDocument(value: unknown, file: string): Promise<ImportDiagnostic[]> {
  return validate(value, file, 'ua', 'homebrew', true);
}

/** Validate a complete record after inheritance against its exact pinned source profile. */
export async function validateReferenceSource(kind: ReferenceKind, value: unknown, file: string): Promise<void> {
  await validate(value, file, file.startsWith('homebrew/ua/') ? 'ua'
    : file.startsWith('homebrew/') ? 'brew' : 'site', REFERENCE_VALIDATORS[kind]);
}
