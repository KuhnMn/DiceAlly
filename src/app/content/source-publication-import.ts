import { object, string, type ContentSource, type ImportDiagnostic } from './content.model';
import type { SourceBookCategory } from './source-publication-categories';
import { rawUrl, type FetchContent } from './github-source';

export interface PublicationMetadata {
  title?: string;
  date?: string;
  category?: SourceBookCategory;
}

const BOOK_GROUPS: ReadonlyMap<string, SourceBookCategory> = new Map([
  ['core', 'core'], ['setting', 'setting'], ['setting-alt', 'setting'],
  ['supplement', 'supplement'], ['supplement-alt', 'supplement'], ['organized-play', 'organized'],
  ['screen', 'accessory'], ['recipe', 'accessory'], ['homecraft', 'accessory'], ['other', 'publication'],
]);

export async function importPublicationMetadata(source: ContentSource, commit: string, fetcher: FetchContent,
  signal?: AbortSignal): Promise<{ metadata: Record<string, PublicationMetadata>; files: string[]; bytes: number; diagnostics: ImportDiagnostic[] }> {
  const indexes = [['adventures.json', 'adventure'], ['books.json', 'book']] as const;
  const results = await Promise.all(indexes.map(async ([file, field]) => {
    try {
      const { value, bytes } = await fetcher(rawUrl(source, commit, file), signal);
      const rows = object(value)?.[field];
      if (!Array.isArray(rows)) throw new Error(`Expected a ${field} array.`);
      const entries: [string, PublicationMetadata][] = [];
      let invalidRows = 0;
      for (const value of rows) {
        const row = object(value);
        const key = (string(row?.['source']).trim() || string(row?.['id']).trim()).toLowerCase();
        const title = string(row?.['name']).trim();
        if (!key || !title) { invalidRows++; continue; }
        const published = string(row?.['published']);
        const date = /^\d{4}-\d{2}-\d{2}$/.test(published) ? published : undefined;
        const category = field === 'adventure' ? 'adventure' : BOOK_GROUPS.get(string(row?.['group']));
        entries.push([key, { title, date, category }]);
      }
      return { file, bytes, entries, message: invalidRows ? `${invalidRows} publication entries without a source ID or title were skipped.` : undefined };
    } catch (error) {
      signal?.throwIfAborted();
      return { file, bytes: 0, message: `Publication metadata could not be loaded: ${String(error)}` };
    }
  }));
  signal?.throwIfAborted();
  // Use the book classification when the same source also has an adventure index entry.
  return {
    metadata: Object.fromEntries(results.flatMap(result => result.entries ?? [])),
    files: results.filter(result => result.entries).map(result => result.file),
    bytes: results.reduce((sum, result) => sum + result.bytes, 0),
    diagnostics: results.flatMap(({ file, message }) => message ? [{ file, message, severity: 'warning', phase: 'discover' }] : []),
  };
}
