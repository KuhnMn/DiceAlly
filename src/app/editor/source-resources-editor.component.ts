import { WizardOriginComponent } from './wizard-origin.component';
import { UsesTotalEditor } from './uses-total-editor';
import { Component, input, output, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExportedCharacter, FeatureSource } from '../models/character.model';
import { RESOURCE_RECOVERY_OPTIONS, resourcePlacement, SourceResource } from '../models/source-resources';
import { UiIconComponent } from '../ui-icon.component';
import { RESOURCE_MODE_LABELS } from '../models/source-resource-labels';
import { USES_TOTAL_OPTIONS, USES_ABILITY_OPTIONS, USES_PB_MULTIPLIERS, usesTotalSelection, setUsesAbility, setUsesMultiplier } from '../models/uses-total';
@Component({
  selector: 'app-source-resources-editor',
  imports: [WizardOriginComponent, FormsModule, UiIconComponent],
  styleUrls: ['./editor.css', './source-category-options.css', './source-resources-editor.component.css'],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: ` <section [class.editor-card]="!source()">
    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h2 class="!mb-0">{{ detached() ? 'Unassigned resources' : 'Resources & Reminders' }}</h2>
      @if (!detached()) {
      <button
        type="button"
        class="action-button compact-button"
        [disabled]="!sources.length"
        (click)="add()"
      >
        <app-ui-icon name="plus" /> Add Entry
      </button>
      }
    </div>
    @if (!sources.length) {
      <p class="text-sm text-on-surface-variant">Add a feature source first.</p>
    }

    <div class="space-y-2">
      @for (resource of visibleResources; track resource.id) {
        <details
          class="rounded-lg border border-outline-variant bg-surface-container"
          [open]="newest === resource.id"
        >
          <summary class="cursor-pointer p-2 text-sm font-semibold">
            {{ resource.name }} <app-wizard-origin [sheet]="sheet()" [path]="['resources', resource.id]" [label]="resource.name" (edited)="change()" />
            <span class="ml-2 text-xs font-normal text-primary">{{ modes[resource.mode] }}</span>
            <span class="text-xs font-normal text-on-surface-variant"
              >· {{ sourceName(resource.sourceId) }}</span
            >
          </summary>
          <div class="pool-fields border-t border-outline-variant p-2">
            <div class="grid grid-cols-2 gap-2">
              <label
                ><span class="field-label">{{ resource.mode === 'note' ? 'Reminder Name' : 'Resource Name' }}</span
                ><input
                  class="editor-input"
                  [ngModel]="resource.name"
                  (ngModelChange)="resource.name = $event; change()"
                  [ngModelOptions]="{ standalone: true }"
              /></label>
              <label
                ><span class="field-label">Source</span
                ><select
                  class="editor-input"
                  [ngModel]="resource.sourceId"
                  (ngModelChange)="setSource(resource, $event)"
                  [ngModelOptions]="{ standalone: true }"
                >
                  @if (!hasSource(resource.sourceId)) {
                    <option [value]="resource.sourceId">Removed source</option>
                  }
                  @for (source of sources; track source.editorId ?? source.name) {
                    <option [value]="source.editorId">{{ source.name }}</option>
                  }
                </select></label
              >
            </div>
            <div class="resource-display-row">
              <label class="block"
                ><span class="field-label">Entry Type</span
                ><select
                  class="editor-input"
                  [(ngModel)]="resource.mode"
                  (ngModelChange)="change()"
                  [ngModelOptions]="{ standalone: true }"
                >
                  <option value="counter">{{ modes.counter }}</option>
                  <option value="note">{{ modes.note }}</option>
                  <option value="both">{{ modes.both }}</option>
                </select></label
              >
              @if (resource.mode !== 'counter') {
                <label class="block"
                  ><span class="field-label">Reminder Value / Text</span
                  ><input
                    class="editor-input"
                    [(ngModel)]="resource.note"
                    (ngModelChange)="change()"
                    [ngModelOptions]="{ standalone: true }"
                    placeholder="For example: 3d6 Sneak Attack"
                /></label>
              }
            </div>
            @if (resource.mode !== 'note') {
              <label class="block">
                <span class="field-label">Total Uses Based On</span>
                <select class="editor-input" [ngModel]="totalSelection(resource.total)"
                  (ngModelChange)="setTotalCalculation(resource, $event)" [ngModelOptions]="{ standalone: true }">
                  @for (option of totalOptions; track option.value) { <option [value]="option.value">{{ option.label }}</option> }
                </select>
              </label>
              <div class="grid grid-cols-2 gap-2">
                @if (resource.total.kind === 'fixed') {
                <label
                  ><span class="field-label">Total Uses</span
                  ><input
                    class="editor-input"
                    type="number"
                    min="0"
                    step="1"
                    [ngModel]="resource.total.value"
                    (ngModelChange)="setTotal(resource, $event)"
                    [ngModelOptions]="{ standalone: true }"
                /></label>
                } @else if (resource.total.kind === 'ability-modifier') {
                <label class="min-w-0">
                  <span class="field-label">Stat</span>
                  <select class="editor-input" [ngModel]="resource.total.ability"
                    (ngModelChange)="setAbility(resource.total, $event); change()" [ngModelOptions]="{ standalone: true }">
                    @for (ability of abilityOptions; track ability.field) { <option [value]="ability.field">{{ ability.label }}</option> }
                  </select>
                </label>
                } @else {
                <label class="min-w-0">
                  <span class="field-label">PB Multiplier</span>
                  <select class="editor-input" [ngModel]="resource.total.multiplier"
                    (ngModelChange)="setMultiplier(resource.total, $event); change()" [ngModelOptions]="{ standalone: true }">
                    @for (multiplier of multipliers; track multiplier) { <option [ngValue]="multiplier">×{{ multiplier }}</option> }
                  </select>
                </label>
                }
                <label
                  ><span class="field-label">Resource Recovery</span
                  ><select
                    class="editor-input"
                    [(ngModel)]="resource.recovery"
                    (ngModelChange)="change()"
                    [ngModelOptions]="{ standalone: true }"
                  >
                    @for (option of recoveries; track option.value) { <option [value]="option.value">{{ option.label }}</option> }
                  </select></label
                >
              </div>
            }
            <fieldset class="min-w-0">
              <legend class="field-label">Show On</legend>
              <div class="grid grid-cols-2 gap-2">
              <label class="source-option"
                ><input
                  type="checkbox"
                  [(ngModel)]="resource.features"
                  (ngModelChange)="change()"
                  [ngModelOptions]="{ standalone: true }"
                />
                <app-ui-icon name="list" /><span>Features</span></label
              ><label class="source-option source-casting"
                ><input
                  type="checkbox"
                  [(ngModel)]="resource.spells"
                  (ngModelChange)="change()"
                  [ngModelOptions]="{ standalone: true }"
                />
                <app-ui-icon name="sparkles" /><span>Spells</span></label
              >
              </div>
            </fieldset>
            <button
              type="button"
              class="secondary-button compact-button"
              (click)="remove(resource)"
            >
              <app-ui-icon name="close" /> Remove {{ resource.mode === 'note' ? 'Reminder' : 'Resource' }}
            </button>
          </div>
        </details>
      } @empty {
        <p class="text-sm text-on-surface-variant">{{ source() ? 'Add a counter or a reminder for ' + source()?.name + '.' : 'No resources or reminders configured.' }}</p>
      }
    </div>
  </section>`,
})
export class SourceResourcesEditorComponent {
  private readonly totals = new UsesTotalEditor();
  readonly totalOptions = USES_TOTAL_OPTIONS;
  readonly abilityOptions = USES_ABILITY_OPTIONS;
  readonly multipliers = USES_PB_MULTIPLIERS;
  readonly setAbility = setUsesAbility;
  readonly setMultiplier = setUsesMultiplier;
  readonly totalSelection = usesTotalSelection;
  setTotalCalculation(resource: SourceResource, value: string) {
    this.totals.select(resource, value);
    this.change();
  }
  readonly modes = RESOURCE_MODE_LABELS;
  readonly recoveries = RESOURCE_RECOVERY_OPTIONS;
  readonly source = input<FeatureSource>();
  readonly detached = input(false);
  get visibleResources() {
    const resources = this.sheet().resources ?? [];
    if (this.detached()) return resources.filter(resource => !this.hasSource(resource.sourceId));
    const source = this.source();
    return source ? resources.filter(resource => resource.sourceId === source.editorId) : resources;
  }
  readonly sheet = input.required<ExportedCharacter>();
  readonly edited = output<void>();
  newest = '';
  get sources() {
    return (this.sheet().character?.featureSources ?? []).filter((source) => source.name?.trim());
  }
  sourceName(id: string) {
    return this.sources.find((source) => source.editorId === id)?.name ?? 'Removed source';
  }
  hasSource(id: string) {
    return this.sources.some((source) => source.editorId === id);
  }
  change() {
    this.edited.emit();
  }
  add() {
    const source = this.source() ?? this.sources[0];
    if (!source) return;
    for (const entry of this.sources) entry.editorId ??= crypto.randomUUID();
    const resource: SourceResource = {
      id: crypto.randomUUID(),
      sourceId: source.editorId!,
      name: 'New Resource',
      mode: 'counter',
      note: '',
      total: { kind: 'fixed', value: 1 },
      used: 0,
      recovery: 'NONE',
      ...resourcePlacement(source),
    };
    (this.sheet().resources ??= []).push(resource);
    this.newest = resource.id;
    this.change();
  }
  setTotal(resource: SourceResource, total: number) {
    if (!Number.isSafeInteger(total) || total < 0) return;
    resource.total = { kind: 'fixed', value: total };
    this.change();
  }
  setSource(resource: SourceResource, id: string) {
    resource.sourceId = id;
    const source = this.sources.find(source => source.editorId === id);
    if (source) Object.assign(resource, resourcePlacement(source));
    this.change();
  }
  remove(resource: SourceResource) {
    this.sheet().resources = this.sheet().resources?.filter((entry) => entry.id !== resource.id);
    for (const entry of [...(this.sheet().features ?? []), ...(this.sheet().spells ?? [])])
      entry.resourceLinks = entry.resourceLinks?.filter((link) => link.resourceId !== resource.id);
    this.change();
  }
}
