import { Component, input, ChangeDetectionStrategy } from '@angular/core';

@Component({
  selector: 'app-spell-filter-section',
  host: { class: 'block min-w-0' },
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <details class="rounded-md border border-outline-variant bg-surface-container">
      <summary class="min-h-10 cursor-pointer content-center px-3 text-sm font-semibold">
        {{ label() }}
        @if (count()) { <span class="ml-1 rounded bg-purple-container px-1.5 text-xs text-on-purple-container">{{ count() }}</span> }
      </summary>
      <div class="min-w-0 border-t border-outline-variant px-3 py-2"><ng-content /></div>
    </details>
  `,
})
export class SpellFilterSectionComponent {
  readonly label = input.required<string>();
  readonly count = input(0);
}
