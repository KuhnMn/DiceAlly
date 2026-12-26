import { WizardOriginComponent } from './wizard-origin.component';
import { forgetChild } from './wizard-prefill';
import { UiIconComponent } from '../ui-icon.component';
import { Component, input, output, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExportedCharacter } from '../models/character.model';
import { ResourceCost, validResourceAmount } from '../models/source-resources';
@Component({
  selector: 'app-resource-links-editor',
  imports: [WizardOriginComponent, FormsModule, UiIconComponent],
  styleUrls: ['./editor.css', './editor-annotations.css'],
  styles: [`.editor-input { min-height: 2rem; padding: .25rem .5rem; font-size: .8125rem; } .field-label { margin-bottom: .125rem; font-size: .6875rem; }`],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: ` <div class="space-y-2">
    @if (availablePool) {
      <button
        type="button"
        class="annotation-button"
        (click)="add()"
      >
        <app-ui-icon name="plus" /> Link Resource
      </button>
    }
    @if (pools.length && !entry().resourceLinks?.length) {
      <p class="text-sm text-on-surface-variant">Link a shared resource and set how much each use costs.</p>
    }
    @for (link of entry().resourceLinks ?? []; track $index; let i = $index) {
      <div class="entry-card resource-fields" [class.variable-cost]="link.amountMax !== undefined">
        <label
          ><span class="field-label">Resource</span
          ><select
            class="editor-input"
            [(ngModel)]="link.resourceId"
            (ngModelChange)="edited.emit()"
            [ngModelOptions]="{ standalone: true }"
          >
            @if (!has(link.resourceId)) {
              <option [value]="link.resourceId">Missing resource</option>
            }
            @for (resource of pools; track resource.id) {
              <option [value]="resource.id" [disabled]="linked(resource.id, link)">
                {{ resource.name }} · {{ sourceName(resource.sourceId) }}
              </option>
            }
          </select></label
        >
        <div class="flex min-w-0 gap-2">
          <label class="min-w-0 flex-1">
            <span class="field-label">{{ link.amountMax === undefined ? 'Cost per use' : 'Minimum' }}</span>
            <input class="editor-input" type="number" inputmode="numeric" min="1" step="1" [value]="link.amount"
              (change)="cost(link, $any($event.target).valueAsNumber); $any($event.target).value = link.amount" />
          </label>
          @if (link.amountMax !== undefined) {
            <label class="min-w-0 flex-1">
              <span class="field-label">Maximum</span>
              <input class="editor-input" type="number" inputmode="numeric" [min]="link.amount" step="1" [value]="link.amountMax"
                (change)="maximum(link, $any($event.target).valueAsNumber); $any($event.target).value = link.amountMax" />
            </label>
          }
        </div>
        <div class="flex items-center">
          @if (originPath().length) {
            <app-wizard-origin [sheet]="sheet()" [path]="originPath()" label="Resource link"
              [child]="{field:'resourceLinks', index:i}" (edited)="edited.emit()" />
          }
          <button
            type="button"
            class="entry-remove" title="Remove resource link"
            aria-label="Remove resource link"
            (click)="remove(i)"
          >
            <app-ui-icon name="trash" />
          </button>
        </div>
        <label class="col-span-full flex min-h-11 w-fit items-center gap-2 text-xs sm:min-h-8">
          <input type="checkbox" [checked]="link.amountMax !== undefined" (change)="variable(link, $any($event.target).checked)" />
          Variable cost
        </label>
      </div>
    }
    @if (!pools.length) {
      <p class="text-xs text-on-surface-variant">
        Add a resource with uses under Sources & Spell Slots first.
      </p>
    }
  </div>`,
})
export class ResourceLinksEditorComponent {
  readonly sheet = input.required<ExportedCharacter>();
  readonly originPath = input<string[]>([]);
  readonly entry = input.required<{ resourceLinks?: ResourceCost[] }>();
  readonly edited = output<void>();
  get pools() {
    return (this.sheet().resources ?? []).filter((resource) => resource.mode !== 'note');
  }
  get availablePool() {
    return this.pools.find(resource => !this.linked(resource.id));
  }
  has(id: string) {
    return this.pools.some((resource) => resource.id === id);
  }
  sourceName(id: string) {
    return (
      this.sheet().character?.featureSources?.find((source) => source.editorId === id)?.name ??
      'Removed source'
    );
  }
  linked(id: string, except?: ResourceCost) {
    return (
      this.entry().resourceLinks?.some((link) => link !== except && link.resourceId === id) ?? false
    );
  }
  add() {
    const pool = this.availablePool;
    if (pool) {
      (this.entry().resourceLinks ??= []).push({ resourceId: pool.id, amount: 1 });
      this.edited.emit();
    }
  }
  remove(index: number) {
    forgetChild(this.sheet(), this.originPath(), {field:'resourceLinks', index});
    this.entry().resourceLinks!.splice(index, 1);
    this.edited.emit();
  }
  variable(link: ResourceCost, enabled: boolean) {
    if (enabled) link.amountMax = Math.min(Number.MAX_SAFE_INTEGER, link.amount + 1);
    else delete link.amountMax;
    this.edited.emit();
  }
  maximum(link: ResourceCost, amountMax: number) {
    if (validResourceAmount({ ...link, amountMax }, link.amount)) {
      link.amountMax = amountMax;
      this.edited.emit();
    }
  }
  cost(link: ResourceCost, amount: number) {
    if (Number.isSafeInteger(amount) && amount > 0) {
      link.amount = amount;
      if (link.amountMax !== undefined && link.amountMax < amount) link.amountMax = amount;
      this.edited.emit();
    }
  }
}
