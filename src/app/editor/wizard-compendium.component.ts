import { Component, effect, input, output, signal } from '@angular/core';
import { ClassProficienciesComponent } from '../compendium/class-proficiencies.component';
import { ClassResourcesComponent } from '../compendium/class-resources.component';
import { CompendiumDetailsComponent } from '../compendium/compendium-details.component';
import { IndexedDbContentCache } from '../content/content-cache';
import { ContentRecord, ImportRevision } from '../content/content.model';
import { ItemView, resolveItemView } from '../content/item-resolver';
import { SheetDetailDialogComponent } from '../sheet/sheet-detail-dialog.component';

/** The wizard can be pinned to a different revision than the main Compendium. */
@Component({
  selector: 'app-wizard-compendium',
  imports: [SheetDetailDialogComponent, CompendiumDetailsComponent, ClassProficienciesComponent, ClassResourcesComponent],
  template: `
    @let record = entry().record;
    <app-sheet-detail-dialog [title]="record.name" [pinnedEntry]="entry()" (closed)="closed.emit()">
      <app-compendium-details [record]="record" [revision]="entry().revision" [itemView]="itemView()" />
      @if (record.kind === 'class') {
        <app-class-proficiencies [owner]="record" />
        <app-class-proficiencies [owner]="record" [multiclass]="true" />
      }
      @if (record.kind === 'class' || record.kind === 'subclass') {
        <app-class-resources [owner]="record" />
      }
    </app-sheet-detail-dialog>
  `,
})
export class WizardCompendiumComponent {
  readonly entry = input.required<{ record: ContentRecord; revision: ImportRevision }>();
  readonly closed = output<void>();
  readonly itemView = signal<ItemView | null>(null);

  constructor() {
    effect(onCleanup => {
      const { record, revision } = this.entry();
      this.itemView.set(null);
      if (record.kind !== 'item') return;
      let active = true;
      onCleanup(() => active = false);
      void resolveItemView(new IndexedDbContentCache(), revision.id, record).then(view => {
        if (active) this.itemView.set(view);
      }).catch(() => { /* Keep the tool's own description available without linked item rules. */ });
    });
  }
}
