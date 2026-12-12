import { Injectable, signal } from '@angular/core';
import { ImportRevision, object, string } from '../content/content.model';
import { IndexedDbContentCache } from '../content/content-cache';
import { SOURCE_PUBLICATION_NAMES } from '../content/source-publication-names';
import { SOURCE_PUBLICATION_DATES } from '../content/source-publications';
import { SOURCE_PUBLICATION_CATEGORIES, SourceBookCategory } from '../content/source-publication-categories';
import { activeContentRevision } from './active-content-revision';
import type { PublicationMetadata } from '../content/source-publication-import';

/** Publication metadata describes source IDs without changing how selection works. */
@Injectable({ providedIn: 'root' })
export class SourceBookNamesService {
  private readonly imported = signal<ReadonlyMap<string, PublicationMetadata>>(new Map());
  private refreshTask?: Promise<void>;

  fullName(source: string): string {
    const key = source.trim().toLowerCase();
    return this.imported().get(key)?.title ?? SOURCE_PUBLICATION_NAMES[key] ?? '';
  }

  category(source: string): SourceBookCategory {
    const key = source.trim().toLowerCase();
    return this.imported().get(key)?.category ?? SOURCE_PUBLICATION_CATEGORIES[key] ?? 'unknown';
  }

  releaseDate(source: string): string | undefined {
    const key = source.trim().toLowerCase();
    return this.imported().get(key)?.date ?? SOURCE_PUBLICATION_DATES[key];
  }

  matchingBooks(books: readonly string[], query: string): readonly string[] {
    const terms = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (!terms.length) return books;
    return books.filter(book => {
      const year = this.releaseDate(book)?.slice(0, 4) ?? '';
      const text = `${book} ${this.fullName(book)} ${year}`.toLowerCase();
      return terms.every(term => text.includes(term));
    });
  }

  setRevision(revision: Pick<ImportRevision, 'homebrewFiles' | 'publicationMetadata'> | undefined): void {
    const metadata = new Map(Object.entries(revision?.publicationMetadata ?? {}));
    for (const file of revision?.homebrewFiles ?? []) {
      const category = file.profile === 'ua' ? 'prerelease' : 'homebrew';
      for (const id of file.sources) {
        const key = id.trim().toLowerCase();
        metadata.set(key, { ...metadata.get(key), category });
      }
      const sources = object(file.document['_meta'])?.['sources'];
      if (!Array.isArray(sources)) continue;
      for (const value of sources) {
        const source = object(value);
        const id = string(source?.['json']).trim().toLowerCase();
        if (!id) continue;
        const title = string(source?.['full']).trim() || undefined;
        const date = string(source?.['dateReleased']);
        const inherited = metadata.get(id);
        metadata.set(id, { category, title: title ?? inherited?.title,
          date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : inherited?.date });
      }
    }
    this.imported.set(metadata);
  }

  refresh(): Promise<void> {
    return this.refreshTask ??= activeContentRevision(new IndexedDbContentCache())
      .then(revision => this.setRevision(revision))
      .catch(() => { /* Optional titles must not prevent source selection. */ })
      .finally(() => { this.refreshTask = undefined; });
  }
}
