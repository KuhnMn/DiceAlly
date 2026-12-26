import { Component, afterRenderEffect, computed, inject, signal, ChangeDetectionStrategy } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { UiIconComponent } from '../ui-icon.component';
import { LibraryNavigationComponent } from '../library-navigation.component';
import { tutorialSteps, tutorialTopics } from './tutorial-content';
import { TutorialService } from './tutorial.service';
import { markTutorialOpened } from './tutorial-visit';

@Component({
  selector: 'app-tutorial',
  imports: [RouterLink, LibraryNavigationComponent, UiIconComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-library-navigation />
    <main class="mx-auto max-w-[900px] space-y-6 p-4 sm:p-6">
      <header class="flex items-center gap-3">
        <a routerLink="/" aria-label="Back to Characters" title="Back to Characters"
          class="inline-flex size-11 shrink-0 items-center justify-center rounded-lg bg-surface-container text-xl hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary">
          <app-ui-icon name="left" />
        </a>
        <h1 class="text-3xl font-bold">DiceAlly Tutorial</h1>
      </header>
      <section class="overflow-hidden rounded-xl border border-outline-variant bg-surface-container shadow-sm" aria-labelledby="practice-title">
        <div class="space-y-3 bg-primary-container p-4 text-on-primary-container sm:p-5">
          <h2 id="practice-title" class="flex items-center gap-2 text-xl font-bold"><app-ui-icon name="book" /> Practice with Rowan</h2>
          <p class="max-w-prose text-sm">Build and play an example character. Progress stays in this browser tab. Use Keep a Copy to add your practice character to Your Characters.</p>
          <div class="flex flex-wrap gap-2">
            <a [routerLink]="practiceRoute()" class="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary">
              {{ tutorial.draft() ? 'Continue Tutorial' : 'Start Tutorial' }}
            </a>
            @if (tutorial.draft()) {
              <button type="button" [disabled]="copying()" (click)="keepCopy()"
                class="rounded-lg bg-secondary-container px-4 py-2 text-sm font-semibold text-on-secondary-container">{{ copying() ? 'Saving…' : 'Keep a Copy' }}</button>
            }
          </div>
          @if (message()) { <p role="status" class="text-sm">{{ message() }}</p> }
        </div>
        <ol class="grid gap-1.5 p-3 sm:grid-cols-2 sm:p-4">
          @for (step of steps; track step.title; let index = $index) {
            <li><a [routerLink]="step.route" (click)="tutorial.goTo(index)"
              [attr.aria-current]="tutorial.step() === index ? 'step' : null"
              class="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm hover:bg-surface-container-high"
              [class.bg-secondary-container]="tutorial.step() === index" [class.text-on-secondary-container]="tutorial.step() === index"
              [class.font-semibold]="tutorial.step() === index">
              <span class="w-5 shrink-0 text-right text-xs tabular-nums">{{ index + 1 }}</span>
              <span class="min-w-0 flex-1">{{ step.title }}</span>
              @if (tutorial.step() === index) { <app-ui-icon name="right" class="shrink-0" /> }
            </a></li>
          }
        </ol>
      </section>
      <section aria-labelledby="tutorial-topics" class="space-y-3">
        <h2 id="tutorial-topics" class="text-xl font-bold">Browse Topics</h2>
        <label class="relative block">
          <span class="sr-only">Search tutorial topics</span>
          <app-ui-icon name="search" class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-on-surface-variant" />
          <input type="search" placeholder="Search tutorial topics…" (input)="query.set($any($event.target).value)"
            class="min-h-11 w-full rounded-lg border border-outline-variant bg-surface-container py-2 pl-9 pr-3 text-base placeholder:text-on-surface-variant focus-visible:outline-2 focus-visible:outline-primary" />
        </label>
        @for (topic of topics(); track topic.id) {
          <details class="group rounded-lg border border-outline-variant bg-surface-container" [open]="!!query().trim() || fragment() === topic.id" [id]="topic.id">
            <summary class="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 font-semibold [&::-webkit-details-marker]:hidden">
              {{ topic.title }} <app-ui-icon name="chevron-down" class="shrink-0 text-primary group-open:rotate-180" />
            </summary>
            <dl class="space-y-3 border-t border-outline-variant px-4 py-3 text-sm">
              @for (entry of topic.entries; track entry[0]) {
                <div><dt class="font-semibold">{{ entry[0] }}</dt><dd class="text-on-surface-variant">{{ entry[1] }}</dd></div>
              }
            </dl>
          </details>
        } @empty { <p role="status" class="text-sm">No matching topics.</p> }
      </section>
    </main>
  `,
})
export class TutorialComponent {
  readonly tutorial = inject(TutorialService);
  readonly steps = tutorialSteps;
  readonly query = signal('');
  readonly copying = signal(false);
  readonly message = signal('');
  readonly fragment = toSignal(inject(ActivatedRoute).fragment);
  private readonly document = inject(DOCUMENT);
  readonly practiceRoute = computed(() => this.steps[this.tutorial.step()].route);

  constructor() {
    markTutorialOpened();
    afterRenderEffect(() => {
      const fragment = this.fragment();
      if (fragment) this.document.getElementById(fragment)?.scrollIntoView?.();
    });
  }
  readonly topics = computed(() => {
    const query = this.query().trim().toLowerCase();
    return tutorialTopics.map(topic => ({
      ...topic,
      entries: topic.title.toLowerCase().includes(query) ? topic.entries
        : topic.entries.filter(entry => entry.some(text => text.toLowerCase().includes(query))),
    })).filter(topic => topic.entries.length);
  });
  async keepCopy() {
    if (this.copying()) return;
    this.copying.set(true);
    this.message.set('');
    try {
      await this.tutorial.keepCopy();
      this.message.set('Practice character added to Your Characters.');
    } catch (error) {
      this.message.set(String(error));
    } finally { this.copying.set(false); }
  }
}
