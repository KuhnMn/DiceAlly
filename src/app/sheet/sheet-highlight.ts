import { afterNextRender, DestroyRef, inject, Injector, signal } from '@angular/core';
import type { CharacterStore } from '../stores/character.store';

/** Reveal an expanded card after Angular renders the updated list and filters. */
export class SheetHighlight {
  readonly id = signal<string | null>(null);
  private readonly injector = inject(Injector);
  private timeout?: ReturnType<typeof setTimeout>;

  constructor(private readonly store: CharacterStore) {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timeout));
  }

  reveal(target: string, destination = target) {
    afterNextRender(() => {
      if (this.store.featureScrollTarget() !== target) return;
      this.store.setFeatureScrollTarget(null);
      const element = document.getElementById(destination);
      if (!element) return;
      element.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      clearTimeout(this.timeout);
      this.id.set(destination);
      this.timeout = setTimeout(() => this.id.set(null), 1600);
    }, { injector: this.injector });
  }
}
