import { Component, computed, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { RouterLink } from '@angular/router';
import { UiIconComponent } from '../ui-icon.component';
import { TutorialService } from './tutorial.service';
import { tutorialSteps } from './tutorial-content';

@Component({
  selector: 'app-tutorial-progress',
  imports: [RouterLink, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <aside class="overflow-hidden rounded-xl border border-outline-variant bg-surface-container shadow-sm" aria-label="Practice tutorial">
      <header class="flex flex-wrap items-start justify-between gap-2 bg-primary-container px-3 py-2.5 text-on-primary-container sm:px-4">
        <div class="min-w-0" aria-live="polite">
          <p class="text-xs font-medium">Step {{ tutorial.step() + 1 }} of {{ steps.length }}</p>
          <h2 class="text-base font-bold">{{ step().title }}</h2>
        </div>
        <div class="ml-auto flex items-center gap-1">
          <button type="button" class="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-xs font-semibold hover:bg-surface-container hover:text-on-surface disabled:opacity-50"
            [disabled]="busy()" (click)="move.emit(null)"><app-ui-icon name="book" /> Topics</button>
          <a [routerLink]="busy() ? null : '/'" [attr.aria-disabled]="busy() ? true : null" [attr.tabindex]="busy() ? -1 : null"
            aria-label="Exit Tutorial to Characters" title="Exit Tutorial to Characters"
            class="inline-flex size-10 items-center justify-center rounded-lg text-base hover:bg-surface-container hover:text-on-surface focus-visible:outline-2 focus-visible:outline-primary aria-disabled:opacity-50">
            <app-ui-icon name="close" />
          </a>
        </div>
      </header>
      <ol class="divide-y divide-outline-variant px-3 sm:px-4">
        @for (action of step().actions; track action.control) {
          <li class="flex items-start gap-2.5 py-2 text-xs leading-relaxed sm:text-sm">
            <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-secondary-container text-base text-on-secondary-container">
              <app-ui-icon [name]="action.icon" />
            </span>
            <span class="min-w-0"><strong class="block text-on-surface">{{ action.control }}</strong><span class="block text-on-surface-variant">{{ action.detail }}</span></span>
          </li>
        }
      </ol>
      <footer class="flex flex-wrap items-center justify-between gap-2 border-t border-outline-variant px-3 py-2 sm:px-4">
        @if (tutorial.step() > 0) {
          <button type="button" class="inline-flex min-h-10 items-center gap-1 rounded-lg px-2 text-sm font-medium hover:bg-surface-container-high disabled:opacity-50"
            [disabled]="busy()" (click)="move.emit(tutorial.step() - 1)"><app-ui-icon name="left" /> Previous</button>
        }
        <button type="button" class="ml-auto inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-semibold text-on-primary hover:brightness-110 disabled:opacity-50"
          [disabled]="busy()" (click)="move.emit(next() ? tutorial.step() + 1 : null)">
          {{ nextLabel() }} <app-ui-icon [name]="next() ? 'right' : 'check'" />
        </button>
      </footer>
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
