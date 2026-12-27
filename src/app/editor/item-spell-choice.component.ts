import { ChangeDetectionStrategy, Component, inject, input, output } from '@angular/core';
import { IndexedDbContentCache } from '../content/content-cache';
import { ContentRecord } from '../content/content.model';
import { spellDefinition } from '../content/spell-adapter';
import { InventoryItem, ItemAttachedSpell } from '../models/character.model';
import { spellSchoolLabel } from '../models/spell-metadata';
import { UiIconComponent } from '../ui-icon.component';
import { EditorCatalog } from './editor-catalog';
import { itemSpellChoice, linkItemSpell, setSpellTracker, unlinkItemSpell } from './item-spell-choice';
import { SourceBookFilterService } from './source-book-filter.service';

@Component({
  selector: 'app-item-spell-choice',
  imports: [UiIconComponent],
  styleUrl: './editor-annotations.css',
  host: { class: 'block min-w-0' },
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    @if (!selectOnce()) {
      <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3 class="font-semibold">Linked spells</h3>
        <button type="button" class="annotation-button" [attr.aria-expanded]="!!catalog" (click)="catalog ? close() : open()">
          <app-ui-icon [name]="catalog ? 'close' : 'plus'" /> {{ catalog ? 'Cancel' : 'Add spell' }}
        </button>
      </div>
      @for (ref of item().entity?.attachedSpells; track ref) {
        <div class="mt-1 space-y-2 rounded-lg bg-surface-container p-2 text-sm">
          <div class="flex items-center gap-2">
            <strong class="min-w-0 flex-1 break-words">{{ ref.name }} <small class="font-normal">{{ ref.source }}</small></strong>
            @if (ref.selectedByUser) {
              <button type="button" class="annotation-button text-error" [attr.aria-label]="'Unlink ' + ref.name"
                (click)="unlink(ref)"><app-ui-icon name="close" /> Unlink</button>
            } @else { <span class="text-xs text-on-surface-variant">From item</span> }
          </div>
          @if (ref.selectedByUser) {
            @let pool = ref.casts?.[0]?.pool;
            @let missing = pool && !hasPool(pool);
            <label class="flex flex-wrap items-center gap-2 text-xs">
              Uses per cast
              <select class="min-h-9 min-w-0 flex-1 rounded border border-outline-variant bg-surface px-2 text-sm"
                [attr.aria-label]="'Use tracker for ' + ref.name" (change)="assign(ref, $event)">
                @if (missing) { <option disabled selected>Tracker removed</option> }
                <option value="" [selected]="!pool">Track manually</option>
                @for (use of item().uses; track use; let index = $index) {
                  <option [value]="index" [selected]="!!pool && pool === use.itemPool">1 × {{ use.tag?.trim() || 'Uses' }} (#{{ index + 1 }})</option>
                }
              </select>
            </label>
            @if (missing) { <p class="text-xs text-error">Choose a tracker or manual tracking to cast again.</p> }
            @if (!item().uses?.length) { <p class="text-xs text-on-surface-variant">Add a tracker under Uses to spend one use per cast.</p> }
          } @else if (ref.usageNotes.length) { <p class="text-xs">{{ ref.usageNotes.join(' · ') }}</p> }
        </div>
      } @empty {
        @if (!catalog) { <p class="text-sm text-on-surface-variant">Add a spell to cast it from this item.</p> }
      }
    }
    @if (catalog; as list) {
      <div class="mt-2 space-y-2 rounded-lg bg-surface-container p-3 text-sm">
        <input type="search" class="w-full rounded border border-outline-variant bg-surface p-2 text-base"
          aria-label="Search spells" placeholder="Search spells" (input)="search($event)" />
        <p class="text-xs text-on-surface-variant">
          @if (level != null) { Level {{ level }} only. }
          Check the item’s spell restrictions.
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
  readonly selectOnce = input(false);
  readonly definition = (record: ContentRecord) => record.spellDefinition ?? spellDefinition(record);
  readonly school = spellSchoolLabel;
  private readonly books = inject(SourceBookFilterService);
  catalog?: EditorCatalog;
  private term = '';

  get level() { return this.item().entity?.item.spellScrollLevel; }
  hasPool(pool: string) { return this.item().uses?.some(use => use.itemPool === pool); }

  ngOnInit() { if (this.selectOnce()) this.open(); }

  open() {
    this.term = '';
    this.catalog = new EditorCatalog(new IndexedDbContentCache());
    void this.catalog.refresh('Import a spell library first.', () => this.query());
  }

  query() {
    const linked = this.item().entity?.attachedSpells;
    return { kinds: ['spell'], search: this.term, includes: (record: ContentRecord) =>
      this.books.allowsRecord(record) && (this.level == null || this.definition(record).level === this.level)
      && !linked?.some(ref => ref.name === record.name && ref.source === record.publication) };
  }

  search(event: Event) {
    this.term = (event.target as HTMLInputElement).value;
    this.catalog?.scheduleSearch(() => this.query());
  }

  save(record: ContentRecord) {
    const charges = this.item().uses?.find(use => use.itemPool === 'charges');
    linkItemSpell(this.item(), itemSpellChoice(record, charges));
    this.close();
    this.edited.emit();
  }

  unlink(ref: ItemAttachedSpell) {
    unlinkItemSpell(this.item(), ref);
    this.close();
    this.edited.emit();
  }

  assign(ref: ItemAttachedSpell, event: Event) {
    const value = (event.target as HTMLSelectElement).value;
    setSpellTracker(ref, value === '' ? undefined : this.item().uses?.[Number(value)]);
    this.edited.emit();
  }

  close() { this.catalog?.dispose(); this.catalog = undefined; }
  ngOnDestroy() { this.close(); }
}
