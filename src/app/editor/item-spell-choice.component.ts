import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { IndexedDbContentCache } from '../content/content-cache';
import { ContentRecord } from '../content/content.model';
import { spellDefinition } from '../content/spell-adapter';
import { InventoryItem } from '../models/character.model';
import { spellSchoolLabel } from '../models/spell-metadata';
import { UiIconComponent } from '../ui-icon.component';
import { EditorCatalog } from './editor-catalog';
import { itemSpellChoice, setItemSpell } from './item-spell-choice';
import { SourceBookFilterService } from './source-book-filter.service';

@Component({
  selector: 'app-item-spell-choice',
  imports: [UiIconComponent],
  host: { class: 'block min-w-0' },
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="flex flex-wrap items-center gap-2 text-sm">
      <button type="button" class="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-secondary-container px-4 py-2 font-medium text-on-secondary-container focus-visible:outline-2 focus-visible:outline-primary"
        [attr.aria-expanded]="!!catalog" (click)="catalog ? close() : open()">
        <app-ui-icon [name]="catalog ? 'close' : 'wand'" />
        {{ catalog ? 'Cancel' : choice ? 'Change Spell' : 'Choose Spell' }}
      </button>
      @if (choice; as selected) {
        <strong class="min-w-0 break-words">{{ selected.name }}</strong>
        <button type="button" class="min-h-10 px-2 text-error" (click)="save()">Unlink Spell</button>
      }
    </div>
    @if (catalog; as list) {
      <div class="mt-2 space-y-2 rounded-lg bg-surface-container p-3 text-sm">
        <input type="search" class="w-full rounded border border-outline-variant bg-surface p-2 text-base"
          aria-label="Search spells" placeholder="Search spells" (input)="search($event)" />
        @if (hasCharges) {
          <label class="flex items-center gap-2"><input type="checkbox" [checked]="charge" (change)="charge = !charge" /> Spend 1 item charge per cast</label>
        }
        <p class="text-xs text-on-surface-variant">
          @if (level != null) { Level {{ level }} only. }
          Check the item’s spell restrictions. @if (!charge) { Track costs manually. }
        </p>
        <div class="max-h-56 overflow-y-auto divide-y divide-outline-variant">
          @for (record of list.results(); track record.key) {
            @let spell = definition(record);
            <button type="button" class="flex w-full flex-wrap justify-between gap-1 py-2 text-left hover:bg-surface-container-high"
              [disabled]="list.loading()" (click)="save(record)">
              <strong>{{ record.name }}</strong>
              <span class="text-xs">Level {{ spell.level }}@if (spell.school) { · {{ school(spell.school) }} } · {{ record.publication }}</span>
            </button>
          } @empty { <p>{{ list.message() || (list.loading() ? 'Searching…' : 'No matching spells in selected sources.') }}</p> }
        </div>
        @if (list.total() > list.pageSize) {
          <div class="flex justify-between text-primary">
            <button type="button" [disabled]="!list.offset || list.loading()" (click)="list.nextPage(-1, query())">Previous</button>
            <button type="button" [disabled]="list.offset + list.pageSize >= list.total() || list.loading()" (click)="list.nextPage(1, query())">Next</button>
          </div>
        }
      </div>
    }
  `,
})
export class ItemSpellChoiceComponent {
  readonly item = input.required<InventoryItem>();
  readonly edited = output<void>();
  readonly definition = (record: ContentRecord) => record.spellDefinition ?? spellDefinition(record);
  readonly school = spellSchoolLabel;
  private readonly books = inject(SourceBookFilterService);
  catalog?: EditorCatalog;
  charge = false;
  private term = '';

  get choice() { return this.item().entity?.attachedSpells?.find(ref => ref.selectedByUser); }
  get level() { return this.item().entity?.item.spellScrollLevel; }
  get hasCharges() { return this.item().uses?.some(use => use.itemPool === 'charges'); }

  open() {
    this.term = '';
    this.charge = !!this.hasCharges && this.choice?.casts?.[0]?.mode !== 'manual';
    this.catalog = new EditorCatalog(new IndexedDbContentCache());
    void this.catalog.refresh('Import a spell library first.', () => this.query());
  }

  query() {
    const fixed = this.item().entity?.attachedSpells?.filter(ref => !ref.selectedByUser);
    return { kinds: ['spell'], search: this.term, includes: (record: ContentRecord) =>
      this.books.allowsRecord(record) && (this.level == null || this.definition(record).level === this.level)
      && !fixed?.some(ref => ref.name === record.name && ref.source === record.publication) };
  }

  search(event: Event) {
    this.term = (event.target as HTMLInputElement).value;
    this.catalog?.scheduleSearch(() => this.query());
  }

  save(record?: ContentRecord) {
    setItemSpell(this.item(), record && itemSpellChoice(record, this.charge));
    this.close();
    this.edited.emit();
  }

  close() { this.catalog?.dispose(); this.catalog = undefined; }
  ngOnDestroy() { this.close(); }
}
