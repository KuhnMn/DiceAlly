import { Component, computed, input, linkedSignal, output, untracked, ChangeDetectionStrategy } from '@angular/core';
import { ResourceCost, resourceCostLabel, validResourceAmount } from '../models/source-resources';

/** Keep the choice local to this action. Switching resources or changing the limits resets it. */
export function resourceAmount(link: () => ResourceCost | undefined, owner: () => string | undefined) {
  const identity = computed(() => {
    const cost = link();
    return JSON.stringify([owner(), cost?.resourceId, cost?.amount, cost?.amountMax]);
  });
  return linkedSignal({ source: identity, computation: (): number | null => untracked(link)?.amount ?? null });
}

@Component({
  selector: 'app-resource-amount',
  host: { class: 'block min-w-0' },
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="flex flex-wrap items-center justify-between gap-1">
      <span class="text-xs font-semibold text-on-surface-variant">Cost · {{ label() }}</span>
      <div class="inline-flex items-center rounded-lg border border-outline-variant bg-surface-container">
        <button type="button" class="min-h-11 min-w-11 rounded-l-lg text-xl disabled:opacity-40"
          aria-label="Decrease cost" [disabled]="disabled() || current() <= cost().amount"
          (click)="step(-1)">−</button>
        <input type="number" inputmode="numeric" step="1" aria-label="Resource cost"
          class="min-h-11 w-14 bg-transparent text-center text-base tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
          [min]="cost().amount" [max]="limit()" [disabled]="disabled()" [value]="amount() ?? ''"
          [attr.aria-invalid]="!valid()" (input)="change($any($event.target).valueAsNumber)" />
        <button type="button" class="min-h-11 min-w-11 rounded-r-lg text-xl disabled:opacity-40"
          aria-label="Increase cost" [disabled]="disabled() || current() >= limit()"
          (click)="step(1)">+</button>
      </div>
    </div>
    @if (!valid()) {
      <p class="mt-1 text-xs text-error" role="status">
        @if (remaining() < cost().amount) { Not enough remaining. }
        @else { Choose a whole number from {{ cost().amount }} to {{ limit() }}. }
      </p>
    }
  `,
})
export class ResourceAmountComponent {
  readonly cost = input.required<ResourceCost>();
  readonly remaining = input.required<number>();
  readonly amount = input.required<number | null>();
  readonly disabled = input(false);
  readonly changed = output<number | null>();
  readonly label = computed(() => resourceCostLabel(this.cost()));
  readonly limit = computed(() => Math.min(this.remaining(), this.cost().amountMax ?? this.cost().amount));
  readonly current = computed(() => this.amount() ?? this.cost().amount);
  readonly valid = computed(() => this.amount() !== null && validResourceAmount(this.cost(), this.current()) && this.current() <= this.limit());
  change(value: number) { this.changed.emit(Number.isFinite(value) ? value : null); }
  step(direction: number) {
    const value = Math.max(this.cost().amount, Math.min(this.limit(), Math.trunc(this.current()) + direction));
    this.change(value);
  }
}
