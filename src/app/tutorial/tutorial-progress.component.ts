import { Component, computed, inject, input, output } from '@angular/core';
import { UiIconComponent } from '../ui-icon.component';
import { TutorialService } from './tutorial.service';
import { tutorialSteps } from './tutorial-content';

@Component({
  selector: 'app-tutorial-progress',
  imports: [UiIconComponent],
  template: `
    <aside class="space-y-2 rounded-lg border border-outline-variant bg-secondary-container p-3 text-on-secondary-container" aria-label="Practice tutorial">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <p class="text-sm font-bold" aria-live="polite">{{ tutorial.step() + 1 }} / {{ steps.length }} · {{ step().title }}</p>
        <button type="button" class="text-xs font-semibold underline" [disabled]="busy()" (click)="move.emit(null)">Tutorial &amp; Topics</button>
      </div>
      <ol class="space-y-1.5">
        @for (action of step().actions; track action.control) {
          <li class="flex items-start gap-2 text-xs leading-relaxed">
            <app-ui-icon [name]="action.icon" class="mt-0.5 shrink-0 text-sm" />
            <span><strong>{{ action.control }}</strong><span class="block">{{ action.detail }}</span></span>
          </li>
        }
      </ol>
      <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 text-xs font-semibold">
        @if (tutorial.step() > 0) {
          <button type="button" class="inline-flex min-h-9 items-center gap-1 underline" [disabled]="busy()" (click)="move.emit(tutorial.step() - 1)"><app-ui-icon name="left" /> Previous Step</button>
        }
        <button type="button" class="ml-auto inline-flex min-h-9 items-center gap-1 rounded-lg bg-primary px-3 text-on-primary disabled:opacity-50"
          [disabled]="busy()" (click)="move.emit(next() ? tutorial.step() + 1 : null)">
          {{ nextLabel() }} <app-ui-icon [name]="next() ? 'right' : 'check'" />
        </button>
      </div>
    </aside>
  `,
})
export class TutorialProgressComponent {
  readonly tutorial = inject(TutorialService);
  readonly busy = input(false);
  readonly move = output<number | null>();
  readonly steps = tutorialSteps;
  readonly step = computed(() => this.steps[this.tutorial.step()]);
  readonly next = computed(() => this.steps[this.tutorial.step() + 1]);
  readonly nextLabel = computed(() => {
    const current = this.step(), next = this.next();
    if (!next) return 'Finish Tutorial';
    if (next.route !== current.route) return next.route === '/tutorial/sheet' ? 'Continue to Sheet' : 'Continue to Creator';
    return 'Next Step';
  });
}
