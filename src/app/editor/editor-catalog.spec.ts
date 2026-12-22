import { vi } from 'vitest';
import { IndexedDbContentCache } from '../content/content-cache';
import { ContentRecord, DEFAULT_CONTENT_SOURCE, ImportRevision } from '../content/content.model';
import { CatalogQuery, EditorCatalog } from './editor-catalog';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

const query: CatalogQuery = { kinds: ['spell'], search: '', includes: () => true };
type SearchPage = Awaited<ReturnType<IndexedDbContentCache['searchCategory']>>;

describe('Shared editor catalog', () => {
  afterEach(() => vi.useRealTimers());

  it('ignores older search results without clearing the newer results or loading state', async () => {
    const cache = new IndexedDbContentCache();
    const catalog = new EditorCatalog(cache);
    catalog.revision.set({ id: 'revision' } as ImportRevision);
    const old = deferred<SearchPage>(); const latest = deferred<SearchPage>();
    vi.spyOn(cache, 'searchCategory').mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const first = catalog.search(query);
    const second = catalog.search({ ...query, search: 'Light' });
    old.resolve({ records: [], total: 99 }); await first;
    expect(catalog.total()).toBe(0); expect(catalog.loading()).toBe(true);
    latest.resolve({ records: [{ name: 'Light' } as ContentRecord], total: 1 }); await second;
    expect(catalog.results()[0].name).toBe('Light');
    expect(catalog.total()).toBe(1); expect(catalog.loading()).toBe(false);
  });

  it('debounces typing and pages the current query with one shared page size', async () => {
    vi.useFakeTimers();
    const cache = new IndexedDbContentCache(); const catalog = new EditorCatalog(cache);
    catalog.revision.set({ id: 'revision' } as ImportRevision);
    const search = vi.spyOn(cache, 'searchCategory').mockResolvedValue({ records: [], total: 0 });
    catalog.offset = 60;
    catalog.scheduleSearch(() => ({ ...query, search: 'L' }));
    catalog.scheduleSearch(() => ({ ...query, search: 'Light' }));
    await vi.advanceTimersByTimeAsync(200);
    expect(search).toHaveBeenCalledTimes(1);
    expect(search.mock.calls[0].slice(2, 5)).toEqual(['Light', 0, 30]);
    await catalog.nextPage(1, query);
    expect(search.mock.calls[1].slice(3, 5)).toEqual([30, 30]);
    catalog.dispose();
  });

  it('keeps the previous page visible and locked through debounce, then clears failed results', async () => {
    vi.useFakeTimers();
    const cache = new IndexedDbContentCache();
    const catalog = new EditorCatalog(cache);
    catalog.revision.set({ id: 'revision' } as ImportRevision);
    const previous = [{ name: 'Light' } as ContentRecord];
    catalog.results.set(previous); catalog.total.set(1);
    const page = deferred<SearchPage>();
    vi.spyOn(cache, 'searchCategory').mockReturnValueOnce(page.promise).mockRejectedValueOnce(new Error('Read failed'));
    catalog.scheduleSearch(() => query);
    expect(catalog.loading()).toBe(true);
    expect(catalog.results()).toBe(previous);
    await vi.advanceTimersByTimeAsync(200);
    expect(catalog.results()).toBe(previous);
    expect(catalog.total()).toBe(1);
    page.resolve({ records: [{ name: 'Spark' } as ContentRecord], total: 1 });
    await vi.advanceTimersByTimeAsync(0);
    expect(catalog.results()[0].name).toBe('Spark');
    expect(catalog.loading()).toBe(false);
    await catalog.search(query);
    expect(catalog.results()).toEqual([]);
    expect(catalog.total()).toBe(0);
    expect(catalog.message()).toContain('Read failed');
  });

  it('uses the latest filters once after refresh preparation and drops rows from a removed library', async () => {
    vi.useFakeTimers();
    const cache = new IndexedDbContentCache();
    const catalog = new EditorCatalog(cache);
    const revision = { id: 'revision' } as ImportRevision;
    catalog.revision.set(revision);
    const rows = [{ name: 'Light' } as ContentRecord];
    catalog.results.set(rows);
    vi.spyOn(cache, 'savedSource').mockResolvedValue(DEFAULT_CONTENT_SOURCE);
    vi.spyOn(cache, 'active').mockResolvedValueOnce(revision).mockResolvedValueOnce(undefined);
    const search = vi.spyOn(cache, 'searchCategory').mockResolvedValue({ records: rows, total: 1 });
    const ready = deferred<void>();
    let text = '';
    const filters = () => ({ ...query, search: text });
    const refresh = catalog.refresh('No import', filters, () => ready.promise);
    text = 'Light';
    catalog.scheduleSearch(filters);
    await vi.advanceTimersByTimeAsync(250);
    expect(search).not.toHaveBeenCalled();
    expect(catalog.results()).toBe(rows);
    expect(catalog.loading()).toBe(true);
    ready.resolve(); await refresh;
    expect(search).toHaveBeenCalledOnce();
    expect(search.mock.calls[0][2]).toBe('Light');
    await catalog.refresh('No import', filters);
    expect(catalog.results()).toEqual([]);
    expect(catalog.loading()).toBe(false);
    expect(catalog.message()).toBe('No import');
  });

  it('does not publish a refresh response after the editor has been destroyed', async () => {
    const cache = new IndexedDbContentCache(); const catalog = new EditorCatalog(cache);
    const source = deferred<undefined>();
    vi.spyOn(cache, 'savedSource').mockReturnValue(source.promise);
    vi.spyOn(cache, 'revisions').mockResolvedValue([]);
    const refresh = catalog.refresh('No import', () => query);
    catalog.dispose(); source.resolve(undefined); await refresh;
    expect(catalog.message()).toBe(''); expect(catalog.revision()).toBeNull();
  });
});
