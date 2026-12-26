import { groupProgression, loadProgression } from '../compendium/class-compendium';
import { Component, effect, input, output, resource, signal, ChangeDetectionStrategy } from '@angular/core';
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
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @let record = entry().record;
    <app-sheet-detail-dialog #reader [title]="record.name" [pinnedEntry]="entry()" (closed)="closed.emit()">
      <app-compendium-details [record]="record" [revision]="entry().revision" [itemView]="itemView()" />
      @if (record.kind === 'class') {
        @if (entry().subclass; as subclass) {
          <h3 class="mt-4 font-semibold">{{ subclass.name }}</h3>
          <app-compendium-details [record]="subclass" [revision]="entry().revision" />
        }
        <app-class-proficiencies [owner]="record" />
        <app-class-proficiencies [owner]="record" [multiclass]="true" />
      }
      @if (record.kind === 'class' || record.kind === 'subclass') {
        <app-class-resources [owner]="record" [subclass]="entry().subclass ?? null" />
      }
      @if (record.kind === 'class') {
        <h3 class="mt-4 font-semibold">Features by Level · {{ entry().subclass?.name ?? 'Base Class' }}</h3>
        @if (progression.error()) { <p role="alert">Could not load class features.</p> }
        @else if (progression.isLoading()) { <p role="status">Loading features…</p> }
        @else if (progression.value(); as progress) {
          <table class="w-full text-left text-sm" aria-label="Class feature progression">
            <thead><tr><th class="pr-3">Level</th><th>Features</th></tr></thead>
            <tbody>
              @for (row of progress.levels; track row.level) {
                <tr class="border-t border-outline-variant">
                  <th scope="row" class="align-top py-2">{{ row.level || '—' }}</th>
                  <td>
                    @for (feature of row.features; track feature.record.key) {
                      <button type="button" class="block py-2 text-left text-primary underline" (click)="reader.openRelated(feature.record)">
                        {{ feature.record.name }}@if (feature.subclass) { · {{ entry().subclass?.name }} }
                      </button>
                    }
                  </td>
                </tr>
              } @empty { <tr><td colspan="2">No features available.</td></tr> }
            </tbody>
          </table>
          @if (progress.missing) { <p class="text-xs">Some features are missing from this library.</p> }
        }
      }
    </app-sheet-detail-dialog>
  `,
})
export class WizardCompendiumComponent {
  readonly entry = input.required<{ record: ContentRecord; revision: ImportRevision; subclass?: ContentRecord }>();
  readonly closed = output<void>();
  readonly itemView = signal<ItemView | null>(null);

  readonly progression = resource({
    params: () => this.entry().record.kind === 'class' ? this.entry() : undefined,
    loader: async ({ params: { record, revision, subclass } }) => {
      const cache = new IndexedDbContentCache();
      const [base, extra] = await Promise.all([
        loadProgression(cache, revision.id, record),
        subclass ? loadProgression(cache, revision.id, record, subclass) : undefined,
      ]);
      return {
        levels: groupProgression(base.rows, extra?.rows ?? []),
        missing: base.missing.length + (extra?.missing.length ?? 0),
      };
    },
  });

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
