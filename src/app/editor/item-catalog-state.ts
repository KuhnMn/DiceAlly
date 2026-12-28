import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import { IndexedDbContentCache } from '../content/content-cache';
import { ContentRecord } from '../content/content.model';
import { activeContentRevision } from './active-content-revision';
import { CatalogQuery, EditorCatalog } from './editor-catalog';
import { SourceBookFilterService } from './source-book-filter.service';

/** Page-scoped library data. Each dialog still owns its additions, previews and custom-item draft. */
@Injectable()
export class ItemCatalogState {
  readonly cache = new IndexedDbContentCache();
  readonly catalog = new EditorCatalog(this.cache);
  private readonly books = inject(SourceBookFilterService);
  readonly types = signal<ContentRecord[]>([]);
  readonly filteredTypes = computed(() => this.types().filter(type => this.books.allowsRecord(type)));
  readonly typesMessage = signal('');
  properties = new Map<string, ContentRecord>();
  search = '';
  private open = false;
  private typeRequest?: { id: string; ready: Promise<void> };

  constructor() {
    inject(DestroyRef).onDestroy(() => this.catalog.dispose());
    this.books.watchFilters(() => {
      if (this.open) this.searchChanged();
      else this.catalog.invalidate();
    }, { skipInitial: true });
  }

  openDialog() {
    this.open = true;
    return this.catalog.ensureLoaded(() => this.refresh());
  }

  closeDialog() { this.open = false; }

  private query(): CatalogQuery {
    const selection = this.books.selected();
    return { kinds: ['item'], search: this.search, includes: record => this.books.allowsRecord(record, selection) };
  }

  searchChanged() { this.catalog.scheduleSearch(() => this.query()); }
  nextPage(direction: number) { return this.catalog.nextPage(direction, this.query()); }

  /** Editing a saved custom item only needs the types, never the full item search. */
  async ensureTypes() {
    if (this.typeRequest) return;
    try {
      const revision = await activeContentRevision(this.cache);
      if (this.typeRequest) return;
      if (revision) await this.loadTypes(revision.id);
      else this.typesMessage.set('Import an item library to choose from its item types.');
    } catch {
      this.typesMessage.set('Item types could not be loaded. Existing types are preserved.');
    }
  }

  private loadTypes(id: string) {
    if (this.typeRequest?.id === id) return this.typeRequest.ready;
    this.types.set([]);
    this.typesMessage.set('Loading item types…');
    const ready: Promise<void> = this.cache.category(id, 'itemType', 0).then(types => {
      if (this.typeRequest?.ready !== ready) return;
      this.types.set(types.sort((a, b) => a.name.localeCompare(b.name) || a.publication.localeCompare(b.publication)));
      this.typesMessage.set(types.length ? '' : 'Import an item library to choose from its item types.');
    }).catch(error => {
      if (this.typeRequest?.ready === ready) {
        this.typeRequest = undefined;
        this.typesMessage.set('Item types could not be loaded. Existing types are preserved.');
      }
      throw error;
    });
    this.typeRequest = { id, ready };
    return ready;
  }

  async refresh() {
    await this.catalog.refresh('Import game data to browse items. You can still add a custom item.', () => this.query(),
      async (revision, isCurrent) => {
        const [properties] = await Promise.all([
          this.cache.category(revision.id, 'itemProperty', 0), this.loadTypes(revision.id),
        ]);
        if (isCurrent()) this.properties = new Map(properties.map(property => [property.key, property]));
      });
    // Invalidation clears the message too. Never discard types for a source-filter change.
    if (!this.catalog.revision() && !this.catalog.loading() && this.catalog.message()) {
      this.typeRequest = undefined;
      this.types.set([]);
      this.properties.clear();
      this.typesMessage.set('Import an item library to choose from its item types.');
    }
  }
}
