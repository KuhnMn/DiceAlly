import { Component, OnDestroy, computed, inject, input, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { SOURCE_BOOK_CATEGORIES, SourceBookCategory } from '../content/source-publication-categories';
import { UiIconComponent } from '../ui-icon.component';
import { DialogScrollLockService } from './dialog-scroll-lock.service';
import { SourceBookNamesService } from './source-book-names.service';
import { SourceBookOptionComponent } from './source-book-option.component';

type BookOrder = 'title' | 'newest' | 'oldest';

@Component({
  selector: 'app-source-book-picker',
  imports: [UiIconComponent, SourceBookOptionComponent],
  templateUrl: './source-book-picker.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./editor.css', './source-book-picker.component.css'],
})
export class SourceBookPickerComponent implements OnDestroy {
  readonly heading = input.required<string>();
  readonly description = input.required<string>();
  readonly summary = input.required<string>();
  readonly books = input.required<readonly string[]>();
  readonly matches = input.required<readonly string[]>();
  readonly selected = input.required<readonly string[]>();
  readonly query = input('');
  readonly emptyText = input('No matching source books.');
  readonly queryChange = output<string>();
  readonly bookToggled = output<string>();
  readonly allBooks = output<void>();
  readonly opened = signal(false);
  readonly category = signal<SourceBookCategory | ''>('');
  readonly order = signal<BookOrder>('title');
  private readonly names = inject(SourceBookNamesService);
  private readonly scrollLock = inject(DialogScrollLockService);
  readonly categories = computed(() => {
    const available = new Set(this.books().map(book => this.names.category(book)));
    return (Object.entries(SOURCE_BOOK_CATEGORIES) as [SourceBookCategory, string][])
      .filter(([id]) => available.has(id));
  });
  readonly activeCategory = computed(() => this.categories().some(([id]) => id === this.category()) ? this.category() : '');
  readonly groups = computed(() => {
    if (!this.opened()) return [];
    const order = this.order();
    const grouped = new Map<SourceBookCategory, string[]>();
    for (const book of this.matches()) {
      const id = this.names.category(book);
      const books = grouped.get(id) ?? [];
      books.push(book);
      grouped.set(id, books);
    }
    return this.categories()
      .filter(([id]) => !this.activeCategory() || this.activeCategory() === id)
      .map(([id, label]) => ({ id, label, books: (grouped.get(id) ?? []).sort((a, b) => this.compare(a, b, order)) }))
      .filter(group => group.books.length);
  });
  private compare(a: string, b: string, order: BookOrder): number {
    if (order !== 'title') {
      const first = this.names.releaseDate(a);
      const second = this.names.releaseDate(b);
      if (first && !second) return -1;
      if (second && !first) return 1;
      if (first && second && first !== second) return order === 'newest' ? second.localeCompare(first) : first.localeCompare(second);
    }
    return (this.names.fullName(a) || a).localeCompare(this.names.fullName(b) || b) || a.localeCompare(b);
  }
  open(dialog: HTMLDialogElement): void {
    dialog.showModal();
    this.scrollLock.lock();
    this.opened.set(true);
  }
  close(dialog: HTMLDialogElement, trigger: HTMLButtonElement): void {
    dialog.close();
    this.releaseLock();
    trigger.focus();
  }
  dismissBackdrop(event: MouseEvent, dialog: HTMLDialogElement, trigger: HTMLButtonElement): void {
    if (event.target === dialog) this.close(dialog, trigger);
  }
  keydown(event: KeyboardEvent, dialog: HTMLDialogElement, trigger: HTMLButtonElement): void {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.close(dialog, trigger);
    }
    if (event.key === 'Enter' && (event.target as HTMLElement).tagName === 'INPUT') event.preventDefault();
  }
  ngOnDestroy(): void { this.releaseLock(); }
  private releaseLock(): void {
    if (!this.opened()) return;
    this.opened.set(false);
    this.scrollLock.unlock();
  }
}
