import { defaultDawnRecovery } from '../services/dawn-recovery';
import { WizardOriginComponent } from './wizard-origin.component';
import { forgetChild } from './wizard-prefill';
import { RecoveryIndicatorComponent } from '../recovery-indicator.component';
import { UiIconComponent } from '../ui-icon.component';
import { Component, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { AppDialogService } from '../services/app-dialog.service';
import type { ExportedCharacter, FeatureNotes, FeatureUses } from '../models/character.model';
import { FormsModule } from '@angular/forms';
import { AnnotatedEntry, EntryAnnotationsEditor } from './entry-annotations-editor';
import { EntryVisibilityComponent } from './entry-visibility.component';
import type { ViewerEntryVisibility } from '../models/entry-visibility';

@Component({
  selector: 'app-entry-annotations-editor',
  imports: [WizardOriginComponent, EntryVisibilityComponent, RecoveryIndicatorComponent, UiIconComponent, FormsModule],
  templateUrl: './entry-annotations.component.html',
  styleUrls: ['./editor.css', './editor-annotations.css', './entry-notes.css', './entry-trackers.css'],
  host: { class: 'block min-w-0' },
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`
    .annotation-panel { border: 1px solid var(--md-sys-color-outline-variant); border-radius: .5rem; padding: .5rem; margin-top: .5rem; }
    .annotation-panel .editor-input { min-height: 2rem; padding: .25rem .5rem; font-size: .8125rem; }
    .annotation-panel .field-label { margin-bottom: .125rem; font-size: .6875rem; }
  `],
})
export class EntryAnnotationsComponent extends EntryAnnotationsEditor {
  readonly sheet = input<ExportedCharacter>();
  readonly originPath = input<string[]>([]);
  readonly entry = input.required<AnnotatedEntry>();
  readonly annotationsEnabled = input(true);
  readonly showUses = input(true);
  readonly showNotes = input(true);
  readonly showBonus = input(false);
  readonly rechargeAmount = input<number | string>();
  readonly defaultDawnRecovery = defaultDawnRecovery;
  readonly spellCount = input<number>();
  readonly showResources = input(false);
  readonly showVisibility = input(true);
  readonly visibilityEntries = input<readonly ViewerEntryVisibility[]>();
  activePanel: 'uses' | 'notes' | 'bonus' | 'resources' | 'spells' | null = null;
  togglePanel(panel: 'uses' | 'notes' | 'bonus' | 'resources' | 'spells') { this.activePanel = this.activePanel === panel ? null : panel; }
  private readonly dialogs = inject(AppDialogService);
  // Undefined opens the first item by default. Null keeps all items collapsed.
  expandedTracker?: FeatureUses | null;
  expandedGroup?: FeatureNotes | null;

  trackerOpen(tracker: FeatureUses) {
    return this.expandedTracker === undefined ? this.entry().uses?.[0] === tracker : this.expandedTracker === tracker;
  }

  override addUses(entry: AnnotatedEntry) {
    super.addUses(entry);
    this.activePanel = 'uses';
    this.expandedTracker = entry.uses?.at(-1);
  }

  override removeUses(entry: AnnotatedEntry, index: number) {
    if (this.expandedTracker === entry.uses?.[index]) this.expandedTracker = undefined;
    forgetChild(this.sheet(), this.originPath(), {field:'uses', index});
    super.removeUses(entry, index);
  }

  groupOpen(group: FeatureNotes) {
    return this.expandedGroup === undefined ? this.entry().notes?.[0] === group : this.expandedGroup === group;
  }

  override addNote(entry: AnnotatedEntry) {
    super.addNote(entry);
    this.activePanel = 'notes';
    this.expandedGroup = entry.notes?.at(-1);
  }

  leaveDraft(event: FocusEvent) {
    // Tab between the text area and its actions without triggering autosave.
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
      this.commitNote();
    }
  }

  override removeNoteEntry(group: FeatureNotes, line: number) {
    const index = this.entry().notes?.indexOf(group) ?? -1;
    if (index >= 0) forgetChild(this.sheet(), this.originPath(), {field:'notes', index, line});
    super.removeNoteEntry(group, line);
  }

  async requestRemoveGroup(group: FeatureNotes) {
    if (group.notes.length && !await this.dialogs.confirm(
      `Remove “${group.tag || 'Notes'}” and all its entries?`, 'Remove Note Group', 'Remove Group'
    )) return;
    const index = this.entry().notes?.indexOf(group) ?? -1;
    if (index < 0) return;
    if (this.groupOpen(group)) this.expandedGroup = undefined;
    forgetChild(this.sheet(), this.originPath(), {field:'notes', index});
    this.removeNote(this.entry(), index);
  }

  readonly edited = output<void>();
  readonly i = crypto.randomUUID();
  change() { this.edited.emit(); }
}
