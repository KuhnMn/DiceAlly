import { Component, computed, input } from '@angular/core';
import { ContentRecord } from '../content/content.model';
import { classFeatureLabels } from './class-feature-labels';

@Component({
  selector: 'app-class-feature-labels',
  host: { class: 'contents' },
  template: `
    @for (label of labels(); track label) {
      <span class="mt-1 mr-1 inline-block rounded bg-tertiary-container px-1.5 py-0.5 text-xs font-medium text-on-tertiary-container"
        [class.optional-variant]="label === 'Optional Variant'">{{ label }}</span>
    }
  `,
  styles: ['.optional-variant { box-shadow: inset 0 0 0 1px var(--md-sys-color-on-tertiary-container); }'],
})
export class ClassFeatureLabelsComponent {
  readonly record = input.required<ContentRecord>();
  readonly labels = computed(() => classFeatureLabels(this.record()));
}
