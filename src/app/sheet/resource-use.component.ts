import { Component, inject, input, signal, ChangeDetectionStrategy } from '@angular/core';
import { ExportedCharacter } from '../models/character.model';
import { ResourceAmountComponent, resourceAmount } from './resource-amount.component';
import { ResourceCost, validResourceAmount, resourceTotal, remainingResource, spendResource } from '../models/source-resources';
import { CharacterStore } from '../stores/character.store';
import { UiIconComponent } from '../ui-icon.component';
import { ResourceSelectComponent, ResourceSelectOption } from './resource-select.component';
@Component({
  selector: 'app-resource-use',
  host: { class: 'block min-w-0' },
  styles: [`
    section { container-type: inline-size; }
    app-resource-amount { flex: 0 0 9.25rem; }
    @container (max-width: 29rem) {
      app-resource-select.variable { flex-basis: 100%; }
      app-resource-amount { flex-grow: 1; }
    }
  `],
  imports: [UiIconComponent, ResourceSelectComponent, ResourceAmountComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `@if (selected(); as cost) {
    <section aria-label="Use feature resource" class="mt-3 flex min-w-0 flex-wrap items-end gap-2">
      <app-resource-select class="min-w-0 flex-1" [class.variable]="cost.amountMax !== undefined" label="Resource" ariaLabel="Use resource"
        [value]="cost.resourceId" [options]="options()" [selectable]="links().length > 1" (changed)="select($event)" />
      @if (cost.amountMax !== undefined) {
        <app-resource-amount [cost]="cost" [remaining]="remaining(cost)"
          [amount]="amount()" (changed)="amount.set($event)" />
      }
      <button type="button" [disabled]="!available(cost)" (click)="use()"
        [attr.aria-label]="'Use ' + (amount() ?? '') + ' ' + name(cost)" [title]="'Cost: ' + (amount() ?? '–') + ' ' + name(cost)"
        class="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-2 font-semibold text-on-primary disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-primary">
        <app-ui-icon name="hand" /> Use @if (cost.amountMax === undefined) { <span class="tabular-nums">({{ cost.amount }})</span> }
      </button>
    </section>
  }`,
})
export class ResourceUseComponent {
  readonly sheet = input.required<ExportedCharacter>();
  readonly links = input<ResourceCost[]>([]);
  readonly featureId = input<string>();
  readonly amount = resourceAmount(() => this.selected(), () => this.featureId());
  private readonly store = inject(CharacterStore);
  private readonly selectedId = signal<string | null>(null);
  selected(): ResourceCost | undefined {
    return this.links().find(cost => cost.resourceId === this.selectedId()) ?? this.links()[0];
  }
  select(id: string) { this.selectedId.set(id); }
  private data() {
    const current = this.store.characterData();
    return current && current.character?.characterUuid === this.sheet().character?.characterUuid
      ? current
      : this.sheet();
  }
  private isCurrent() {
    const current = this.store.characterData(), bound = this.sheet();
    return !current || current === bound || !!bound.character?.characterUuid && current.character?.characterUuid === bound.character.characterUuid;
  }
  name(cost: ResourceCost) {
    return (
      this.data().resources?.find((resource) => resource.id === cost.resourceId)?.name ??
      'Missing resource'
    );
  }
  balance(cost: ResourceCost) {
    const resource = this.data().resources?.find(resource => resource.id === cost.resourceId);
    const remaining = resource && resource.mode !== 'note' ? remainingResource(resource, this.data()) : 0;
    return `${remaining}/${resource ? resourceTotal(resource, this.data()) : 0}`;
  }
  options(): ResourceSelectOption[] {
    return this.links().map(cost => {
      const resource = this.data().resources?.find(resource => resource.id === cost.resourceId);
      return { value: cost.resourceId, label: this.name(cost), balance: this.balance(cost),
        recovery: resource ? (resource.recovery === 'NONE' ? 'MANUAL' : resource.recovery) : undefined };
    });
  }
  remaining(cost: ResourceCost) {
    const resource = this.data().resources?.find(pool => pool.id === cost.resourceId);
    return resource && resource.mode !== 'note' ? remainingResource(resource, this.data()) : 0;
  }
  available(cost: ResourceCost) {
    const amount = this.amount();
    const links = this.featureId()
      ? this.data().features?.find(feature => feature.editorId === this.featureId())?.resourceLinks
      : this.links();
    return this.isCurrent() && amount !== null && validResourceAmount(cost, amount)
      && this.remaining(cost) >= amount && !!links?.some(link => link.resourceId === cost.resourceId
        && link.amount === cost.amount && link.amountMax === cost.amountMax);
  }
  use(cost = this.selected()) {
    const amount = this.amount();
    if (!cost || amount === null || !this.available(cost)) return;
    const next = spendResource(this.data(), cost, amount);
    if (next) this.store.setCharacter(next);
  }
}
