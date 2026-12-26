import { NgTemplateOutlet } from '@angular/common';
import { Component, TemplateRef, input, output, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExportedCharacter } from '../models/character.model';
import { WizardState } from './wizard-prefill';
import { resourceImportKind, resourceImportName, resourceImportReminder, resourceImportSetting, ResourceImportSetting, WizardResourceColumn } from './wizard-resources';
import { RESOURCE_RECOVERY_OPTIONS } from '../models/source-resources';
import { RESOURCE_MODE_LABELS } from '../models/source-resource-labels';

@Component({
  selector: 'app-wizard-resources',
  imports: [FormsModule, NgTemplateOutlet],
  styleUrl: './editor.css',
  styles: ['.editor-input { min-height: 2rem; padding: .25rem .5rem; font-size: .8125rem; }'],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <section class="mb-3 space-y-2 rounded-lg border border-outline-variant p-2 text-sm" aria-label="Resource and reminder import">
      <h4 class="font-semibold">Resources &amp; Reminders</h4>
      <p class="text-xs text-on-surface-variant">Resources track spendable uses. Reminders display information without spending it. Selected entries replace saved definitions or are added again if deleted. Spent uses are preserved.</p>
        @for (column of columns(); track column.id) {
          @let config = setting(column);
          <div class="rounded bg-surface-container p-2">
            @let attached = combined(column);
            <div class="grid min-w-0 items-center gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto]">
              <div class="min-w-0">
                <label class="flex min-h-8 items-center gap-2">
                  <input type="checkbox" class="shrink-0" [ngModel]="config.enabled"
                    (ngModelChange)="update(column, {enabled: $event})" [ngModelOptions]="{standalone:true}" [disabled]="attached"
                    [attr.aria-label]="'Import ' + column.owner + ': ' + column.name" />
                  <span class="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                    <span class="font-medium">{{ column.name }} <span class="text-primary">· {{ column.value }} @if (column.total; as total) { @if (total.kind === 'proficiency-bonus') { ({{ total.multiplier }} × PB) } }</span></span>
                    @if (!numeric(column) || attached || typeLabel(column) === modes.both) {
                      <span class="text-xs text-on-surface-variant">{{ attached ? 'Attached Reminder' : typeLabel(column) }}</span>
                    }
                  </span>
                </label>
                <div class="flex items-center text-[11px] text-on-surface-variant">
                  <span>{{ column.owner }} · {{ column.table }}</span>
                  <ng-container [ngTemplateOutlet]="book()" [ngTemplateOutletContext]="{ $implicit: column.featureKey ?? column.ownerKey }" />
                </div>
              </div>
              @if (numeric(column)) {
                <label class="flex min-w-0 items-center justify-between gap-2 text-xs text-on-surface-variant">
                  <span class="shrink-0">Entry Type</span>
                  <select class="editor-input !w-auto" [ngModel]="kind(column)" (ngModelChange)="update(column, {kind:$event})"
                    [ngModelOptions]="{standalone:true}" [attr.aria-label]="'Entry type for ' + column.name">
                    <option value="counter">{{ modes.counter }}</option>
                    <option value="note">{{ modes.note }}</option>
                  </select>
                </label>
              }
            </div>
            @if (config.enabled && !attached) {
              <div class="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label><span class="field-label">{{ kind(column) === 'counter' ? 'Resource Name' : 'Reminder Name' }}</span><input class="editor-input" [ngModel]="name(column)"
                  (ngModelChange)="update(column, {name:$event})" [ngModelOptions]="{standalone:true}" /></label>
                @if (kind(column) === 'counter') {
                  <label><span class="field-label">Resource Recovery</span><select class="editor-input" [ngModel]="config.recovery ?? 'LONG_REST'"
                    (ngModelChange)="update(column, {recovery:$event})" [ngModelOptions]="{standalone:true}" [attr.aria-label]="'Recovery for ' + column.name">
                    @for (option of recoveries; track option.value) { <option [value]="option.value">{{ option.label }}</option> }
                  </select></label>
                  <label><span class="field-label">Attached Reminder</span><select class="editor-input"
                    [ngModel]="config.reminderId ?? ''" (ngModelChange)="update(column, {reminderId:$event})" [ngModelOptions]="{standalone:true}" [attr.aria-label]="'Reminder for ' + column.name">
                    <option value="">No Reminder</option>
                    @for (reminder of reminders(column); track reminder.id) { <option [value]="reminder.id">{{ reminder.name }} · {{ reminder.value }}</option> }
                  </select></label>
                }
              </div>
            }
          </div>
        } @empty { <p class="text-xs text-on-surface-variant">No supported resources or reminders at this class level.</p> }
    </section>`,
})
export class WizardResourcesComponent {
  private readonly nameDrafts = new Map<string, string>();
  readonly modes = RESOURCE_MODE_LABELS;
  readonly recoveries = RESOURCE_RECOVERY_OPTIONS;
  readonly book = input<TemplateRef<{ $implicit: string | undefined }> | null>(null);
  readonly sheet = input.required<ExportedCharacter>();
  readonly state = input.required<WizardState>();
  readonly columns = input.required<WizardResourceColumn[]>();
  readonly edited = output<void>();
  setting(column: WizardResourceColumn) { return resourceImportSetting(this.sheet(), this.state(), column); }
  numeric(column: WizardResourceColumn) { return typeof column.value === 'number'; }
  kind(column: WizardResourceColumn) { return resourceImportKind(this.sheet(), this.state(), column); }
  typeLabel(column: WizardResourceColumn) {
    return RESOURCE_MODE_LABELS[resourceImportReminder(this.sheet(), this.state(), column, this.columns()) ? 'both' : this.kind(column)];
  }
  name(column: WizardResourceColumn) {
    const draft = this.nameDrafts.get(column.id);
    if (draft !== undefined) return draft;
    const configured = this.setting(column).name;
    return configured !== undefined && configured !== column.name ? configured
      : resourceImportName(this.sheet(), this.state(), column, this.columns());
  }
  update(column: WizardResourceColumn, patch: Partial<ResourceImportSetting>) {
    if (patch.name !== undefined) this.nameDrafts.set(column.id, patch.name);
    (this.state().resourceImports ??= {})[column.id] = { ...this.setting(column), ...patch };
    this.edited.emit();
  }
  reminders(column: WizardResourceColumn) {
    return this.columns().filter(candidate => candidate.id !== column.id && this.kind(candidate) === 'note' && candidate.sourceId === column.sourceId);
  }
  combined(column: WizardResourceColumn) {
    return this.kind(column) === 'note' && this.columns().some(candidate => this.setting(candidate).enabled
      && resourceImportReminder(this.sheet(), this.state(), candidate, this.columns())?.id === column.id);
  }
}
