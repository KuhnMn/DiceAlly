import { ContentCache } from './content-cache';
import { ADAPTER_VERSION, ContentSource, ContentRecord, HomebrewFile, ImportProgress, ImportRevision, sourceIdentity, validateSource } from './content.model';
import { finalizeContentImport, isHomebrew } from './content-finalizer';
import { stageHomebrewFiles } from './homebrew-package';
import { CONTENT_SCHEMA_ID } from './generated/schema-version';
import { requiresContentReimport } from './content-compatibility';

export interface HomebrewImportOptions {
  namespace: string;
  source: ContentSource;
  base?: ImportRevision;
  file?: HomebrewFile;
  removeFileId?: string;
  bytes: number;
  signal?: AbortSignal;
  progress?: (progress: ImportProgress) => void;
}

/** Add/update one selected file atomically. The active core and other homebrew files remain installed. */
export async function importHomebrew(cache: ContentCache, options: HomebrewImportOptions): Promise<ImportRevision> {
  const started = performance.now();
  const { base, file, signal, removeFileId } = options;
  const source = validateSource(options.source);
  if (base && (base.namespace !== options.namespace || base.sourceIdentity !== sourceIdentity(source)
    || base.source.branch !== source.branch)) {
    throw new Error('The installed revision belongs to a different content library.');
  }
  if (base && requiresContentReimport(base)) {
    throw new Error('Reimport the content library before changing homebrew. Its installed format uses an older adapter or schema snapshot.');
  }
  signal?.throwIfAborted();
  // The same document can be selected as a local file or URL; do not install a second copy.
  const duplicate = file && base?.homebrewFiles?.find(installed => installed.digest === file.digest);
  if (file && duplicate) {
    if (duplicate.id === file.id || !base?.homebrewFiles?.some(installed => installed.id === file.id)) return base!;
    throw new Error(`The updated contents are already installed as ${duplicate.name}. The previous homebrew was retained.`);
  }
  if (removeFileId && !base?.homebrewFiles?.some(installed => installed.id === removeFileId)) {
    throw new Error('That homebrew file is no longer installed.');
  }
  if ((!file && !removeFileId) || (file && removeFileId)) throw new Error('Select one file to import or remove.');
  const files = (base?.homebrewFiles ?? []).filter(existing => existing.id !== (file?.id ?? removeFileId));
  if (file) files.push(file);
  const revision: ImportRevision = {
    id: crypto.randomUUID(), namespace: options.namespace, source,
    sourceIdentity: sourceIdentity(source), commit: base?.commit ?? file!.digest.slice(0, 40),
    adapterVersion: ADAPTER_VERSION, createdAt: new Date().toISOString(), status: 'staging',
    schemaSnapshot: CONTENT_SCHEMA_ID,
    publicationMetadata: base?.publicationMetadata,
    files: (base?.files ?? []).filter(path => !path.startsWith('homebrew/')), diagnostics: [],
    metrics: { bytes: 0, records: 0, elapsedMs: 0, mappedBytes: 0 },
  };
  signal?.throwIfAborted();
  await cache.stage(revision);
  try {
    // Keep installed materialized core records. Replay homebrew raw definitions so updating
    // a file removes obsolete entries and newly installed dependencies can resolve old links.
    if (base) {
      let completed = 0;
      let batch: ContentRecord[] = [];
      const flush = async () => {
        if (!batch.length) return;
        await cache.put(revision.id, batch);
        revision.metrics.records += batch.length;
        batch = [];
      };
      const report = () => options.progress?.({ phase: 'copy-library', completed, total: base.metrics.records,
        unit: 'entries', bytes: options.bytes, records: revision.metrics.records });
      report();
      await cache.visit(base.id, async record => {
        signal?.throwIfAborted();
        if (!isHomebrew(record)) batch.push(record);
        if (++completed % 128 === 0) { await flush(); report(); }
      });
      signal?.throwIfAborted();
      await flush();
      report();
    }
    await stageHomebrewFiles(cache, revision, files, signal, options.progress, options.bytes);
    return await finalizeContentImport(cache, revision, {
      signal, progress: options.progress, bytes: options.bytes, started, shouldProcess: isHomebrew,
    });
  } catch (error) {
    await cache.discard(revision.id).catch(() => undefined);
    throw error;
  }
}
