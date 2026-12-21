import { Component, afterRenderEffect, computed, inject, signal } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { LibraryNavigationComponent } from '../library-navigation.component';
import { tutorialSteps, tutorialTopics } from './tutorial-content';
import { TutorialService } from './tutorial.service';

@Component({
  selector: 'app-tutorial',
  imports: [RouterLink, LibraryNavigationComponent],
  template: `
    <app-library-navigation />
    <main class="mx-auto max-w-[900px] space-y-6 p-4 sm:p-6">
      <h1 class="text-3xl font-bold">DiceAlly Tutorial</h1>
      <section class="space-y-3 rounded-xl border border-outline-variant bg-primary-container p-4 text-on-primary-container sm:p-5" aria-labelledby="practice-title">
        <h2 id="practice-title" class="text-xl font-bold">Practice with Rowan</h2>
        <p class="text-sm">Build and play an example character. Progress stays in this browser tab. Use Keep a Copy to add your practice character to Your Characters.</p>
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
        <ol class="grid gap-1 sm:grid-cols-2">
          @for (step of steps; track step.title; let index = $index) {
            <li><a [routerLink]="index === 0 ? '/tutorial/creator' : step.route" (click)="tutorial.goTo(index)"
              [attr.aria-current]="tutorial.step() === index ? 'step' : null"
              class="flex min-h-9 items-center rounded px-2 text-sm hover:bg-surface-container hover:text-on-surface"
              [class.font-bold]="tutorial.step() === index">{{ index + 1 }}. {{ step.title }}</a></li>
          }
        </ol>
      </section>
      <section aria-labelledby="tutorial-topics" class="space-y-3">
        <h2 id="tutorial-topics" class="text-xl font-bold">Browse Topics</h2>
        <label class="block text-sm font-semibold">Search Topics
          <input type="search" class="mt-1 w-full rounded-lg border border-outline-variant bg-surface-container p-2 text-base" (input)="query.set($any($event.target).value)" />
        </label>
        @for (topic of topics(); track topic.id) {
          <details class="rounded-lg border border-outline-variant bg-surface-container" [open]="!!query().trim() || fragment() === topic.id" [id]="topic.id">
            <summary class="cursor-pointer px-4 py-3 font-semibold">{{ topic.title }}</summary>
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
  readonly practiceRoute = computed(() => this.tutorial.step() === 0 ? '/tutorial/creator' : this.steps[this.tutorial.step()].route);

  constructor() {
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
