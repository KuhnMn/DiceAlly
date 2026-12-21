import { Component, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TutorialService } from './tutorial.service';
import { tutorialSteps } from './tutorial-content';

@Component({
  selector: 'app-tutorial-progress',
  imports: [RouterLink],
  template: `
    <aside class="space-y-2 rounded-lg border border-outline-variant bg-secondary-container p-3 text-on-secondary-container" aria-label="Practice tutorial">
      <div class="flex flex-wrap items-baseline justify-between gap-2">
        <p class="text-sm font-bold">{{ tutorial.step() + 1 }} / {{ steps.length }} · {{ step().title }}</p>
        <a routerLink="/tutorial" class="text-xs font-semibold underline">Tutorial &amp; Topics</a>
      </div>
      <p class="text-xs leading-relaxed">{{ step().instruction }}</p>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-semibold">
        @if (tutorial.step() > 0) { <button type="button" class="min-h-8 underline" (click)="tutorial.goTo(tutorial.step() - 1)">Previous Step</button> }
        @if (tutorial.step() < steps.length - 1) { <button type="button" class="min-h-8 underline" (click)="tutorial.goTo(tutorial.step() + 1)">Next Step</button> }
        @if (inSheet() && step().page) {
          <a routerLink="/tutorial/creator" class="inline-flex min-h-8 items-center underline">Open Creator</a>
        }
        @if (!inSheet() && step().sheetPage) {
          <button type="button" class="min-h-8 underline" (click)="viewSheet.emit()">Save and Open Practice Sheet</button>
        }
        @if (step().route === '/content') {
          <a routerLink="/content" class="inline-flex min-h-8 items-center underline">Manage Game Data</a>
          <a routerLink="/compendium" class="inline-flex min-h-8 items-center underline">Compendium</a>
        }
      </div>
    </aside>
  `,
})
export class TutorialProgressComponent {
  readonly tutorial = inject(TutorialService);
  readonly viewSheet = output<void>();
  readonly inSheet = input(false);
  readonly steps = tutorialSteps;
  readonly step = () => this.steps[this.tutorial.step()];
}
