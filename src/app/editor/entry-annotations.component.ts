import { RecoveryIndicatorComponent } from '../recovery-indicator.component';
import { UiIconComponent } from '../ui-icon.component';
import { afterNextRender, Component, ElementRef, Injector, inject, input, output, viewChildren } from '@angular/core';
import { AppDialogService } from '../services/app-dialog.service';
import type { FeatureNotes } from '../models/character.model';
import { FormsModule } from '@angular/forms';
import { AnnotatedEntry, EntryAnnotationsEditor } from './entry-annotations-editor';
import { HorizontalRowDirective } from '../sheet/horizontal-row.directive';
import { EntryVisibilityComponent } from './entry-visibility.component';
import type { ViewerEntryVisibility } from '../models/entry-visibility';

@Component({
  selector: 'app-entry-annotations-editor',
  imports: [EntryVisibilityComponent, HorizontalRowDirective, RecoveryIndicatorComponent, UiIconComponent, FormsModule],
  templateUrl: './entry-annotations.component.html',
  styleUrls: ['./editor.css', './editor-annotations.css', './entry-notes.css'],
  host: { class: 'block min-w-0' },
  styles: [`
    .annotation-panel { border: 1px solid var(--md-sys-color-outline-variant); border-radius: .5rem; padding: .5rem; margin-top: .5rem; }
    .annotation-panel .editor-input { min-height: 2rem; padding: .25rem .5rem; font-size: .8125rem; }
    .annotation-panel .field-label { margin-bottom: .125rem; font-size: .6875rem; }
    .annotation-remove { display: inline-flex; align-items: center; justify-content: center; width: 2rem; min-height: 2rem; flex-shrink: 0; border-radius: .375rem; }
  `],
})
export class EntryAnnotationsComponent extends EntryAnnotationsEditor {
  readonly entry = input.required<AnnotatedEntry>();
  readonly annotationsEnabled = input(true);
  readonly showUses = input(true);
  readonly showNotes = input(true);
  readonly showBonus = input(false);
  readonly showResources = input(false);
  readonly showVisibility = input(true);
  readonly visibilityEntries = input<readonly ViewerEntryVisibility[]>();
  activePanel: 'uses' | 'notes' | 'bonus' | 'resources' | null = null;
  togglePanel(panel: 'uses' | 'notes' | 'bonus' | 'resources') { this.activePanel = this.activePanel === panel ? null : panel; }
  override addUses(entry: AnnotatedEntry) { super.addUses(entry); this.activePanel = 'uses'; }
  private readonly injector = inject(Injector);
  private readonly dialogs = inject(AppDialogService);
  private readonly groupNames = viewChildren<ElementRef<HTMLInputElement>>('groupName');

  override addNote(entry: AnnotatedEntry) {
    super.addNote(entry);
    this.activePanel = 'notes';
    afterNextRender(() => {
      const field = this.groupNames().at(-1)?.nativeElement;
      field?.focus();
      queueMicrotask(() => field?.select());
    }, { injector: this.injector });
  }

  leaveDraft(event: FocusEvent) {
    // Tab between the text area and its actions without triggering autosave.
    if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
      this.commitNote();
    }
  }

  async requestRemoveGroup(group: FeatureNotes) {
    if (group.notes.length && !await this.dialogs.confirm(
      `Remove “${group.tag || 'Notes'}” and all its entries?`, 'Remove Note Group', 'Remove Group'
    )) return;
    const index = this.entry().notes?.indexOf(group) ?? -1;
    if (index >= 0) this.removeNote(this.entry(), index);
  }

  readonly edited = output<void>();
  readonly i = crypto.randomUUID();
  change() { this.edited.emit(); }
}
