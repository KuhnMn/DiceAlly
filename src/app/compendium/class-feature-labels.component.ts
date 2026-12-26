import { Component, computed, input, ChangeDetectionStrategy } from '@angular/core';
import { ContentRecord } from '../content/content.model';
import { classFeatureLabels } from './class-feature-labels';

@Component({
  selector: 'app-class-feature-labels',
  host: { class: 'contents' },
  template: `
    @for (label of labels(); track label) {
      <span class="mt-1 mr-1 inline-block rounded px-1.5 py-0.5 text-xs font-medium"
        [class]="label === 'Optional Variant'
          ? 'optional-variant bg-secondary-container text-on-secondary-container'
          : 'bg-tertiary-container text-on-tertiary-container'">{{ label }}</span>
    }
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: ['.optional-variant { box-shadow: inset 0 0 0 1px currentColor; }'],
})
export class ClassFeatureLabelsComponent {
  readonly record = input.required<ContentRecord>();
  readonly labels = computed(() => classFeatureLabels(this.record()));
}
