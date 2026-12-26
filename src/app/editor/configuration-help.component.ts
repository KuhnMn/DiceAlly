import { Component, computed, input, ChangeDetectionStrategy } from '@angular/core';
import { InfoButtonComponent } from '../info-button.component';
import { tutorialTopics } from '../tutorial/tutorial-content';

/** Keep the Creator and the corresponding tutorial topics in sync. */
@Component({
  selector: 'app-configuration-help',
  imports: [InfoButtonComponent],
  host: { class: 'inline-flex' },
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-info-button [title]="topic().title">
      @for (entry of topic().entries; track entry[0]) {
        <div><h3 class="font-semibold">{{ entry[0] }}</h3><p>{{ entry[1] }}</p></div>
      }
      <ng-content />
    </app-info-button>
  `,
})
export class ConfigurationHelpComponent {
  readonly section = input.required<'features' | 'spells' | 'resources'>();
  readonly topic = computed(() => tutorialTopics.find(topic => topic.id === this.section())!);
}
