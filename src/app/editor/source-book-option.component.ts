import { Component, computed, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { SourceBookNamesService } from './source-book-names.service';

@Component({
  selector: 'app-source-book-option',
  template: `
    <label [class.selected]="selected()">
      <input type="checkbox" [checked]="selected()" (change)="selectedChange.emit($any($event.target).checked)" />
      <span class="book-title">
        {{ fullName() || book() }}
        @if (fullName() && fullName() !== book()) {
          <small>{{ book() }}@if (year()) { · {{ year() }} }</small>
        } @else if (year()) {
          <small>{{ year() }}</small>
        }
      </span>
    </label>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './source-book-option.component.css',
})
export class SourceBookOptionComponent {
  readonly book = input.required<string>();
  readonly selected = input(false);
  readonly selectedChange = output<boolean>();
  private readonly names = inject(SourceBookNamesService);
  readonly fullName = computed(() => this.names.fullName(this.book()));
  readonly year = computed(() => this.names.releaseDate(this.book())?.slice(0, 4));
}
