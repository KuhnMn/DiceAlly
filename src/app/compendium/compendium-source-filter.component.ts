import { Component, OnInit, computed, inject, input, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { relevantSources } from './compendium-sources';
import { SourceBookNamesService } from '../editor/source-book-names.service';
import { SourceBookPickerComponent } from '../editor/source-book-picker.component';

/** Controlled selection: a list owns its copy and never writes shared defaults. */
@Component({
  selector: 'app-compendium-source-filter',
  imports: [SourceBookPickerComponent],
  host: { class: 'block min-w-0' },
  template: `
    <app-source-book-picker [heading]="label()" description="Your selection is remembered for this view. No selection includes all books."
      [summary]="selected().length ? selectedBooks().length + ' selected' : 'All Books'"
      [books]="books()" [matches]="visibleBooks()" [selected]="selected()" [query]="query()"
      (queryChange)="query.set($event)" (bookToggled)="toggle($event)" (allBooks)="selectedChange.emit([])">
      <button source-actions type="button" class="secondary-button" (click)="useDefaults()">Use Defaults</button>
    </app-source-book-picker>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: '../editor/editor.css',
})
export class CompendiumSourceFilterComponent implements OnInit {
  readonly names = inject(SourceBookNamesService);
  ngOnInit() { void this.names.refresh(); }
  readonly books = input.required<readonly string[]>();
  readonly selected = input.required<readonly string[]>();
  readonly defaults = input.required<readonly string[]>();
  readonly label = input('Source Books');
  readonly selectedChange = output<string[]>();
  readonly query = signal('');
  readonly selectedBooks = computed(() => relevantSources(this.selected(), this.books()));
  readonly visibleBooks = computed(() => this.names.matchingBooks([...new Set(this.books())].sort(), this.query()));
  useDefaults() { this.selectedChange.emit([...this.defaults()]); }
  toggle(book: string) {
    const selected = this.selectedBooks();
    this.selectedChange.emit(selected.includes(book) ? selected.filter(value => value !== book) : [...selected, book]);
  }
}
