import { BrowseSummaryBuilder } from './content-browse-summary';
import { canonicalReferenceRecord, isReferenceKind, referenceSourceData } from './reference-record-adapter';
import { canonicalMonsterRecord, monsterSourceData } from './monster-adapter';
import { canonicalItemRecord, itemSourceData } from './item-adapter';
import { canonicalCharacterOption, characterOptionSourceData, isCharacterOptionKind } from './character-option-adapter';
import { ContentCache } from './content-cache';
import { inheritCopy } from './content-adapter';
import { ContentRecord, entityKey, ImportDiagnostic, ImportProgress, ImportRevision, object } from './content.model';
import { materializeContent, MATERIALIZATION_STEPS } from './content-materializer';
import { buildReferenceIndex, linkContent } from './content-linker';
import { canonicalSpellRecord, spellSourceData } from './spell-adapter';
import { canonicalClassRecord, classSourceData, isClassKind } from './class-adapter';
import { assertSpeciesDefinition } from './species-adapter';

export class ContentImportError extends Error {
  constructor(message: string, readonly diagnostics: ImportDiagnostic[], readonly revision?: ImportRevision) { super(message); }
}
export interface FinalizationOptions {
  foundry?: import('./foundry').FoundryIndex;
  signal?: AbortSignal;
  progress?: (progress: ImportProgress) => void;
  overlay?: unknown;
  bytes: number;
  started: number;
  /** Appending homebrew uses the installed core snapshots as dependency inputs, not new definitions. */
  shouldProcess?: (record: ContentRecord) => boolean;
}
export function isHomebrew(record: ContentRecord) { return record.file.startsWith('homebrew/'); }

/** Both full-library and single-file imports share copy resolution, materialization and linking. */
export async function finalizeContentImport(cache: ContentCache, revision: ImportRevision, options: FinalizationOptions) {
  const signal = options.signal;
  const diagnostics = revision.diagnostics;
  const bytes = options.bytes;
  const shouldProcess = options.shouldProcess ?? (() => true);
  const encoder = new TextEncoder();
  // A bounded write buffer works with both cursor-backed and in-memory caches.
  let batch: ContentRecord[] = [];
  const flush = async () => {
    if (!batch.length) return;
    signal?.throwIfAborted();
    await cache.put(revision.id, batch);
    batch = [];
  };
  const queue = async (record: ContentRecord) => {
    batch.push(record);
    if (batch.length >= 128) await flush();
  };
  const supplementNames = new Map((revision.homebrewFiles ?? []).map(file =>
    [`homebrew/${file.profile === 'ua' ? 'ua/' : ''}${file.id}.json`, file.name]));
  const displayFile = (file: string) => supplementNames.get(file) ?? file;
  const report = (phase: ImportProgress['phase'], completed = 0, total = 0, file?: string, unit: ImportProgress['unit'] = 'entries') =>
    options.progress?.({ phase, completed, total, file: file ? displayFile(file) : undefined, bytes, records: revision.metrics.records, unit });
  report('inherit');
  let inheritedCount = 0;
  const resolve = async (record: ContentRecord, ancestors = new Set<string>()): Promise<ContentRecord> => {
    signal?.throwIfAborted();
    if (!shouldProcess(record)) return record;
    const copy = object(record.data['_copy']);
    if (!copy) return record;
    if (ancestors.has(record.key)) throw new Error('Cyclic copy inheritance.');
    ancestors.add(record.key);
    const key = entityKey(record.kind, { ...record.data, ...copy });
    const base = await cache.get(revision.id, key);
    if (!base) throw new Error(`Copy base not found: ${key}`);
    const inherited = await resolve(base, ancestors);
    const templates = [];
    const refs = copy['_templates'];
    if (refs !== undefined && !Array.isArray(refs)) throw new Error('Copy templates must be an array.');
    for (const value of (refs as unknown[] | undefined) ?? []) {
      const ref = object(value);
      if (!ref) throw new Error('Invalid copy template reference.');
      const templateKey = entityKey('monsterTemplate', ref);
      const template = await cache.get(revision.id, templateKey);
      if (!template) throw new Error(`Copy template not found: ${templateKey}`);
      templates.push((await resolve(template, new Set(ancestors))).data);
    }
    const updated = { ...record, data: inheritCopy(isClassKind(inherited.kind) && inherited.classDefinition ? classSourceData(inherited)
      : isCharacterOptionKind(inherited.kind) && inherited.characterOption ? characterOptionSourceData(inherited)
      : inherited.kind === 'spell' && inherited.spellDefinition ? spellSourceData(inherited)
      : inherited.kind === 'item' && inherited.itemDefinition ? itemSourceData(inherited)
      : inherited.kind === 'monster' && inherited.monsterDefinition ? monsterSourceData(inherited)
      : isReferenceKind(inherited.kind) ? referenceSourceData(inherited) : inherited.data, record.data, templates, record.kind) };
    await cache.put(revision.id, [updated]);
    return updated;
  };
  await cache.visit(revision.id, async record => {
    try { await resolve(record); }
    catch (error) {
      signal?.throwIfAborted();
      diagnostics.push({ severity: 'error', phase: 'inherit', file: record.file, record: record.key, entryName: record.name, message: String(error) });
    }
    if (++inheritedCount % 128 === 0) report('inherit', inheritedCount, revision.metrics.records, record.file);
  });
  const reportBuilding = (completed: number, added = 0, file?: string) =>
    options.progress?.({ phase: 'materialize', completed, total: MATERIALIZATION_STEPS.length, unit: 'steps',
      step: MATERIALIZATION_STEPS[completed], file: file ? displayFile(file) : undefined, bytes,
      records: revision.metrics.records + added });
  const materialized = await materializeContent(cache, revision.id, diagnostics, signal,
    reportBuilding, shouldProcess);
  revision.metrics.records += materialized.added;
  const definitionStep = MATERIALIZATION_STEPS.length - 1;
  reportBuilding(definitionStep);
  // Application definitions are built after copies/materialization and before reference linking.
  let definitions = 0;
  await cache.visit(revision.id, async record => {
    signal?.throwIfAborted();
    if (!shouldProcess(record)) return;
    options.foundry?.enrich(record);
    if (record.kind === 'species' && record.foundry) { await queue(record); return; }
    if (!isClassKind(record.kind) && !isCharacterOptionKind(record.kind) && record.kind !== 'item' && record.kind !== 'monster' && !isReferenceKind(record.kind)) return;
    try { await queue(isReferenceKind(record.kind) ? await canonicalReferenceRecord(record) : isClassKind(record.kind) ? canonicalClassRecord(record) : record.kind === 'item' ? canonicalItemRecord(record) : record.kind === 'monster' ? canonicalMonsterRecord(record) : canonicalCharacterOption(record)); }
    catch (error) { diagnostics.push({ severity: 'error', phase: 'materialize', file: record.file, record: record.key, entryName: record.name, message: String(error) }); }
    if (++definitions % 128 === 0) reportBuilding(definitionStep, 0, record.file);
  });
  await flush();
  reportBuilding(MATERIALIZATION_STEPS.length);
  report('link');
  let linked = 0;
  const referenceIndex = await buildReferenceIndex(cache, revision.id, signal);
  await cache.visit(revision.id, async record => {
    signal?.throwIfAborted();
    try {
      const { links, diagnostics: issues } = linkContent(record, referenceIndex);
      diagnostics.push(...issues.map(issue => isHomebrew(record) && issue.message.startsWith('missing ')
        ? { ...issue, severity: 'warning' as const } : issue));
      if (shouldProcess(record) || JSON.stringify(links) !== JSON.stringify(record.links)) await queue({ ...record, links });
    } catch (error) { diagnostics.push({ severity: 'error', phase: 'link', file: record.file, record: record.key, entryName: record.name, message: String(error) }); }
    if (++linked % 128 === 0) report('link', linked, revision.metrics.records, record.file);
  });
  await flush();
  // Android secondary spell-source file: publication -> spell name -> class membership data.
  const sources = object(options.overlay ?? {});
  if (!sources) throw new Error('Invalid spells/sources.json overlay.');
  report('finalize');
  await cache.visit(revision.id, async record => {
    signal?.throwIfAborted();
    if (record.kind === 'spell' && shouldProcess(record)) {
      const publication = object(sources[record.publication]);
      const memberships = object(publication?.[record.name]);
      try { await queue(canonicalSpellRecord(record, memberships)); }
      catch (error) { diagnostics.push({ severity: 'error', phase: 'finalize', file: record.file, record: record.key, entryName: record.name, message: String(error) }); }
    }
  });
  await flush();

  // Missing external item/species definitions remain visible diagnostics, never trigger downloads.
  for (const issue of diagnostics) {
    if (issue.file.startsWith('homebrew/') && /Missing or ambiguous .* definition:|Item base not found:|Subrace parent not found:/.test(issue.message)) {
      issue.severity = 'warning';
    }
  }
  let browsing: BrowseSummaryBuilder | undefined = new BrowseSummaryBuilder(revision.id);
  let mappedBytes = 0;
  let count = 0;
  await cache.visit(revision.id, async record => {
    signal?.throwIfAborted();
    if (record.kind === 'species') {
      try { assertSpeciesDefinition(record.species); }
      catch (error) { diagnostics.push({ severity: 'error', file: record.file, record: record.key, message: String(error) }); }
    }
    try { browsing?.add(record); }
    catch (error) {
      browsing = undefined;
      diagnostics.push({ severity: 'warning', file: record.file, message: `Browsing metadata could not be prepared: ${String(error)}` });
    }
    count++;
    mappedBytes += encoder.encode(JSON.stringify(record)).byteLength;
  });
  revision.metrics = { bytes, records: count, elapsedMs: Math.round(performance.now() - options.started), mappedBytes };
  for (const issue of diagnostics) {
    const name = supplementNames.get(issue.file);
    if (name) issue.fileName = name;
  }
  if (diagnostics.some(issue => issue.severity === 'error')) {
    throw new ContentImportError('Content validation failed. The previous cache is still active.', diagnostics, revision);
  }
  signal?.throwIfAborted();
  if (browsing) {
    try { await cache.saveBrowseSummary?.(revision.id, browsing.build()); }
    catch (error) { diagnostics.push({ severity: 'warning', file: '', message: `Browsing metadata could not be saved: ${String(error)}` }); }
  }
  signal?.throwIfAborted();
  revision.status = 'ready';
  await cache.activate(revision, signal, true);
  report('complete', revision.files.length, revision.files.length, undefined, 'files');
  return revision;
}
