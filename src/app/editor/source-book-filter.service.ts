import { Injectable, effect, signal, untracked } from '@angular/core';
import type { ContentRecord } from '../content/content.model';
import { isReprinted, isReskinned } from '../content/content-visibility';
import { individualSourceBooks, matchesSourceBooks } from '../content/source-book-selection';

// The revised core set includes the Monster Manual published in 2025.
export const CORE_2024 = ['XDMG', 'XMM', 'XPHB'] as const;

const STORAGE_KEY = 'ally-creator-source-books';
const REPRINT_STORAGE_KEY = 'ally-hide-reprinted-content';
const RESKIN_STORAGE_KEY = 'ally-hide-reskinned-content';

/** A browsing preference shared by creator catalogs and compendium defaults, independent of the sheet. */
@Injectable({ providedIn: 'root' })
export class SourceBookFilterService {
  readonly selected = signal<string[]>(this.readSelection(), {
    // Account sync reapplies the same sorted, deduplicated books as a fresh array.
    equal: (a, b) => a.length === b.length && a.every((book, index) => book === b[index]),
  });
  readonly hideReprinted = signal(this.readVisibility(REPRINT_STORAGE_KEY));
  readonly hideReskinned = signal(this.readVisibility(RESKIN_STORAGE_KEY));

  /** Register in the component constructor so Angular disposes the effect with the editor. */
  watchFilters(refresh: () => void, options: { skipInitial?: boolean } = {}) {
    let skip = options.skipInitial;
    return effect(() => {
      this.selected();
      this.hideReprinted();
      this.hideReskinned();
      if (skip) { skip = false; return; }
      untracked(refresh);
    });
  }

  isVisible(record: ContentRecord, hideReprinted = this.hideReprinted(), hideReskinned = this.hideReskinned()) {
    return (!hideReprinted || !isReprinted(record)) && (!hideReskinned || !isReskinned(record));
  }

  allowsRecord(record: ContentRecord, selection: readonly string[] = this.selected()) {
    return this.allows(record.publication, selection) && this.isVisible(record);
  }

  setHideReprinted(hidden: boolean) {
    this.hideReprinted.set(hidden);
    try { localStorage.setItem(REPRINT_STORAGE_KEY, JSON.stringify(hidden)); } catch { /* Memory-only when storage is unavailable. */ }
  }

  setHideReskinned(hidden: boolean) {
    this.hideReskinned.set(hidden);
    try { localStorage.setItem(RESKIN_STORAGE_KEY, JSON.stringify(hidden)); } catch { /* Memory-only when storage is unavailable. */ }
  }

  allows(book: string, selection: readonly string[] = this.selected()) {
    return matchesSourceBooks(book, selection);
  }

  setSelection(books: string[]) {
    const selection = individualSourceBooks(books).sort();
    this.selected.set(selection);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(selection)); } catch { /* Memory-only when storage is unavailable. */ }
  }

  toggle(book: string) {
    const selected = this.selected();
    this.setSelection(selected.includes(book) ? selected.filter(value => value !== book) : [...selected, book]);
  }

  private readSelection(): string[] {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null');
      // A saved empty array explicitly opts into all books.
      if (Array.isArray(value) && value.every(book => typeof book === 'string')) return individualSourceBooks(value).sort();
    } catch { /* Start with core books when storage is unavailable. */ }
    return [...CORE_2024];
  }

  private readVisibility(key: string): boolean {
    try { return localStorage.getItem(key) !== 'false'; } catch { return true; }
  }
}
