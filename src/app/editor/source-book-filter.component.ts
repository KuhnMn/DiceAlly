import { ensureBrowseSummary } from '../content/content-browse-summary';
import { Component, OnInit, computed, inject, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { IndexedDbContentCache } from '../content/content-cache';
import { CORE_2024, SourceBookFilterService } from './source-book-filter.service';
import { activeContentRevision } from './active-content-revision';
import { SourceBookNamesService } from './source-book-names.service';
import { SourceBookPickerComponent } from './source-book-picker.component';
import { individualSourceBooks } from '../content/source-book-selection';

@Component({
  selector: 'app-source-book-filter',
  imports: [SourceBookPickerComponent],
  templateUrl: './source-book-filter.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './editor.css',
})
export class SourceBookFilterComponent implements OnInit {
  readonly heading = input('Source Books');
  readonly description = input('Filter the creator’s classes, species, features, spells and tools by book. New compendium categories start with these books, then remember their own filters. No selection includes all books. Already added entries stay visible.');
  readonly filter = inject(SourceBookFilterService);
  readonly coreSelected = computed(() => this.filter.selected().length === CORE_2024.length
    && CORE_2024.every(book => this.filter.selected().includes(book)));
  useCoreBooks() { this.filter.setSelection([...CORE_2024]); }
  readonly names = inject(SourceBookNamesService);
  readonly books = signal<string[]>([]);
  readonly allBooks = computed(() => individualSourceBooks([...this.books(), ...this.filter.selected()]).sort());
  readonly loading = signal(false);
  readonly error = signal('');
  private readonly cache = new IndexedDbContentCache();
  private refreshTask?: Promise<void>;
  readonly search = signal('');
  readonly visibleBooks = computed(() => this.names.matchingBooks(this.allBooks(), this.search()));
  async ngOnInit() { await this.refresh(); }
  refresh(): Promise<void> {
    return this.refreshTask ??= this.loadBooks().finally(() => { this.refreshTask = undefined; });
  }
  private async loadBooks() {
    this.loading.set(true); this.error.set('');
    try {
      const revision = await activeContentRevision(this.cache);
      this.names.setRevision(revision);
      this.books.set(revision ? (await ensureBrowseSummary(this.cache, revision.id)).sources : []);
    } catch (error) { this.error.set(String(error)); }
    finally { this.loading.set(false); }
  }
}
