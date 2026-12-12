import { IndexedDbContentCache } from './content-cache';
import { ContentImportError, importContent } from './content-importer';
import { ContentImportRequest } from './content-import-request';
import { downloadHomebrewUpdate, downloadHomebrewUrl } from './homebrew-updates';
import { importHomebrew } from './homebrew-importer';
import { MAX_HOMEBREW_BYTES, readHomebrewFile } from './homebrew-package';
import { ImportProgress } from './content.model';
import { ContentSchemaError } from './content-schema';

let controller: AbortController | undefined;
addEventListener('message', async ({ data }: MessageEvent<ContentImportRequest>) => {
  if (data.action === 'cancel') { controller?.abort(); return; }
  if (controller) return;
  controller = new AbortController();
  let latest: ImportProgress | undefined;
  try {
    const cache = new IndexedDbContentCache();
    const signal = controller.signal;
    const progress = (progress: ImportProgress) => {
      latest = progress;
      postMessage({ type: 'progress', progress });
    };
    if (data.action === 'check-homebrew') {
      const base = await cache.active(data.namespace, data.source);
      const result = await downloadHomebrewUpdate(base, data.fileId, signal);
      postMessage({ type: 'homebrew-checked', fileId: data.fileId, revisionId: base?.id, state: result.state });
      return;
    }
    const revision = await cache.withImport(data.namespace, async () => {
      const base = await cache.active(data.namespace, data.source);
      if (data.action === 'import') return importContent(cache, {
        namespace: data.namespace, source: data.source, signal, progress, homebrewFiles: base?.homebrewFiles,
      });
      if (data.action === 'remove-homebrew') return importHomebrew(cache, {
        namespace: data.namespace, source: data.source, base, removeFileId: data.fileId, bytes: 0, signal, progress,
      });
      if (data.action === 'update-homebrew') {
        const { file, bytes } = await downloadHomebrewUpdate(base, data.fileId, signal, undefined, progress);
        return importHomebrew(cache, { namespace: data.namespace, source: data.source, base, file, bytes, signal, progress });
      }
      let value: unknown;
      let bytes: number;
      let name: string;
      if (data.file) {
        name = data.file.name;
        progress({ phase: 'read', file: name, completed: 0, total: 0, bytes: 0, records: 0 });
        if (data.file.size > MAX_HOMEBREW_BYTES) throw new Error('JSON files must be 32 MB or smaller.');
        const text = await data.file.text();
        signal.throwIfAborted();
        value = JSON.parse(text); bytes = data.file.size;
      } else {
        const { file, bytes } = await downloadHomebrewUrl(data.url ?? '', signal, undefined, data.profile, progress);
        return importHomebrew(cache, { namespace: data.namespace, source: data.source, base, file, bytes, signal, progress });
      }
      progress({ phase: 'validate', file: name, completed: 0, total: 0, bytes, records: 0 });
      const file = await readHomebrewFile(value, name, undefined, data.profile);
      return importHomebrew(cache, { namespace: data.namespace, source: data.source, base, file, bytes, signal, progress });
    });
    postMessage({ type: 'complete', revision });
  } catch (error) {
    const cancelled = controller.signal.aborted;
    const message = error instanceof Error ? error.message : String(error);
    const diagnostics = cancelled ? [] : error instanceof ContentImportError || error instanceof ContentSchemaError ? error.diagnostics
      : [{ severity: 'error', file: latest?.file ?? '', phase: latest?.phase === 'complete' ? undefined : latest?.phase, message }];
    postMessage({ type: 'error', message: cancelled ? (data.action === 'check-homebrew' ? 'Update check cancelled. Installed content retained.' : 'Import cancelled. Previous content retained.') : message,
      diagnostics });
  } finally { controller = undefined; }
});
