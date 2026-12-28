import { contentReference } from './editor-content-helpers';
import { signal } from '@angular/core';
import { IndexedDbContentCache } from '../content/content-cache';
import { ContentRecord, ImportRevision } from '../content/content.model';
import { activeContentRevision } from './active-content-revision';

export interface CatalogQuery {
  kinds: string[];
  search: string;
  includes: (record: ContentRecord) => boolean;
  order?: (a: ContentRecord, b: ContentRecord) => number;
}

/**
 * Shared catalog state, paging and asynchronous request handling.
 * Each editor supplies its own query and entry actions. The request counters ensure
 * that an old IndexedDB response cannot replace a newer search or a closed editor.
 */
export class EditorCatalog {
  readonly results = signal<ContentRecord[]>([]);
  readonly revision = signal<ImportRevision | null>(null);
  readonly total = signal(0);
  readonly loading = signal(false);
  readonly message = signal('');
  readonly pageSize = 30;
  offset = 0;
  private searchVersion = 0;
  private refreshVersion = 0;
  private preparing = false;
  private failed = false;
  private timer?: ReturnType<typeof setTimeout>;

  constructor(private readonly cache: IndexedDbContentCache) {}

  reference(record: ContentRecord) {
    const revision = this.revision();
    return revision ? contentReference(record, revision) : undefined;
  }

  private invalidateSearch() {
    clearTimeout(this.timer);
    this.searchVersion++;
    this.offset = 0;
  }

  private clearResults() {
    this.results.set([]);
    this.total.set(0);
  }

  /** Reuse a completed lookup or an in-flight request while the dialog is closed. */
  ensureLoaded(refresh: () => Promise<void>) {
    if (this.loading() || (this.revision() && !this.failed)) return;
    return refresh();
  }

  invalidate() {
    this.refreshVersion++;
    this.preparing = false;
    this.revision.set(null);
    this.message.set('');
    this.invalidateSearch();
    this.clearResults();
    this.loading.set(false);
  }

  /** Keep rows mounted but disable selection until the latest query completes. */
  scheduleSearch(query: () => CatalogQuery) {
    this.invalidateSearch();
    // Refresh reads the current filters once its metadata is ready.
    if (this.preparing || !this.revision()) return;
    this.loading.set(true);
    this.timer = setTimeout(() => void this.search(query()), 200);
  }

  async search(query: CatalogQuery) {
    clearTimeout(this.timer);
    const revision = this.revision();
    if (!revision || this.preparing) return;
    const version = ++this.searchVersion;
    this.loading.set(true);
    try {
      const page = await this.cache.searchCategory(
        revision.id, query.kinds, query.search, this.offset, this.pageSize, query.includes, query.order,
        () => version === this.searchVersion,
      );
      if (version !== this.searchVersion) return;
      this.failed = false;
      this.results.set(page.records);
      this.total.set(page.total);
      this.message.set('');
    } catch (error) {
      if (version === this.searchVersion) {
        this.clearResults();
        this.failed = true;
        this.message.set(String(error));
      }
    } finally {
      if (version === this.searchVersion) this.loading.set(false);
    }
  }

  /** Optional preparation loads editor-specific metadata, such as available spell classes. */
  async refresh(
    emptyMessage: string,
    query: () => CatalogQuery,
    prepare?: (revision: ImportRevision, isCurrent: () => boolean) => Promise<void>,
  ) {
    const version = ++this.refreshVersion;
    const isCurrent = () => version === this.refreshVersion;
    this.invalidateSearch();
    this.preparing = true;
    this.loading.set(true);
    try {
      const revision = await activeContentRevision(this.cache);
      if (!isCurrent()) return;
      // Never pair retained rows with a different library revision.
      if (revision?.id !== this.revision()?.id) this.clearResults();
      this.revision.set(revision ?? null);
      if (!revision) {
        this.preparing = false;
        this.loading.set(false);
        this.message.set(emptyMessage);
        return;
      }
      await prepare?.(revision, isCurrent);
      if (!isCurrent()) return;
      this.preparing = false;
      await this.search(query());
    } catch (error) {
      if (isCurrent()) {
        this.preparing = false;
        this.clearResults();
        this.failed = true;
        this.message.set(String(error));
        this.loading.set(false);
      }
    }
  }

  nextPage(direction: number, query: CatalogQuery) {
    this.offset = Math.max(0, this.offset + direction * this.pageSize);
    return this.search(query);
  }

  dispose() {
    clearTimeout(this.timer);
    this.searchVersion++;
    this.refreshVersion++;
  }
}
