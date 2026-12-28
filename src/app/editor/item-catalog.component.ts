import { ItemSpellChoiceComponent } from './item-spell-choice.component';
import { setContainer } from '../models/inventory-layout';
import { contentEntries } from '../content/content-entries';
import { ItemVehicleDefinition, itemTypeUid } from '../content/item.model';
import { VehicleItemDetailsComponent } from '../sheet/vehicle-item-details.component';
import { vehicleItemStatistics } from '../sheet/vehicle-item-presentation';
import { CatalogMembershipIndex, catalogEntryKeys } from './catalog-membership-index';
import { ListControlsComponent } from '../list-controls.component';
import { CatalogResultRowComponent } from './catalog-result-row.component';
import { DescriptionDialogComponent } from './description-dialog.component';
import { UiIconComponent } from '../ui-icon.component';
import { ChangeDetectorRef, Component, DoCheck, OnDestroy, OnInit, effect, inject, input, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DisplayItem, Entry, ExportedCharacter, InventoryItem } from '../models/character.model';
import { ContentRecord } from '../content/content.model';
import { ItemCatalogState } from './item-catalog-state';
import { CatalogDialogComponent } from './catalog-dialog.component';
import { SourceBookFilterComponent } from './source-book-filter.component';
import { EntryRendererComponent } from '../entries/entry-renderer.component';
import { createInventoryEntry, createItemSnapshot, setCustomItemDescription } from './item-selection';
import { newEditorId } from './editor-identity';
import { itemSourceData } from '../content/item-adapter';
import { itemRuleEntries } from '../content/item-resolver';
import { EquipmentDetailsComponent } from '../sheet/equipment-details.component';

/** Shared acquisition dialog for play and creation. Annotation editing belongs only to the creator. */
@Component({
  selector: 'app-item-catalog',
  imports: [ItemSpellChoiceComponent, EquipmentDetailsComponent, VehicleItemDetailsComponent, ListControlsComponent, CatalogResultRowComponent, DescriptionDialogComponent, UiIconComponent, FormsModule, RouterLink, CatalogDialogComponent, SourceBookFilterComponent, EntryRendererComponent],
  templateUrl: './item-catalog.component.html', changeDetection: ChangeDetectionStrategy.Eager,
 styleUrl: './editor.css',
})
export class ItemCatalogComponent implements OnInit, OnDestroy, DoCheck {
  readonly sheet = input.required<ExportedCharacter>();
  private readonly membership = new CatalogMembershipIndex<InventoryItem>();
  ngDoCheck() { this.membership.clear(); }
  readonly edited = output<void>();
  readonly closed = output<void>();
  readonly library = inject(ItemCatalogState);
  readonly catalog = this.library.catalog;
  readonly preview = signal<{ record: ContentRecord; entity?: DisplayItem } | null>(null);
  private readonly view = inject(ChangeDetectorRef);
  customName = '';
  customDescription = '';
  customValue: number | null = null;
  customType = '';
  get customValueValid() {
    return this.customValue == null || (Number.isSafeInteger(this.customValue) && this.customValue >= 0);
  }
  stackable = false;
  asContainer = false;
  quantity = 1;
  error = '';
  adding = false;
  catalogAdded = 0;
  pendingSpellItem?: InventoryItem;

  finishSpellChoice() {
    const item = this.pendingSpellItem;
    if (!item) return;
    this.pendingSpellItem = undefined;
    this.append(this.sheet(), item);
  }

  private disposed = false;
  constructor() {
    effect(() => {
      const types = this.library.filteredTypes();
      if (this.customType && !types.some(type => type.key === this.customType)) this.customType = '';
    });
  }
  ngOnInit() { void this.library.openDialog(); }
  ngOnDestroy() { this.disposed = true; this.library.closeDialog(); }
  refreshContent() {
    this.customType = '';
    return this.library.refresh();
  }
  async openPreview(record: ContentRecord) {
    const revision = this.catalog.revision();
    if (!revision) return;
    const request = { record };
    this.preview.set(request);
    try {
      const entity = await createItemSnapshot(this.library.cache, record, revision);
      if (!this.disposed && this.preview() === request && this.catalog.revision() === revision) {
        this.preview.set({ record, entity });
      }
    } catch { /* The catalog's local description is still available. */ }
  }
  hasExisting(record: ContentRecord) {
    const entries = this.sheet().inventory ?? [];
    return this.membership.has(entries, catalogEntryKeys, JSON.stringify(['key', record.key]))
      || this.membership.has(entries, catalogEntryKeys, JSON.stringify(['name', record.name, record.publication]));
  }
  catalogEntries(record: ContentRecord): Entry[] {
    const item = itemSourceData(record);
    const type = this.library.types().find(type => record.links.some(link => link.role === 'item-type' && link.target === type.key));
    const typeEntries = type ? itemRuleEntries(type, item) as Entry[] : [];
    const properties = record.links.filter(link => link.role === 'item-property').flatMap(link => {
      const definition = this.library.properties.get(link.target);
      if (!definition) return [];
      const entries = itemRuleEntries(definition, item) as Entry[];
      return entries.length ? [{ type: 'entries' as const, name: definition.name, entries }] : [];
    });
    return [...contentEntries(record), ...typeEntries, ...properties];
  }
  vehicleItemData(record: ContentRecord): ItemVehicleDefinition { return itemSourceData(record) as ItemVehicleDefinition; }
  catalogSummary(record: ContentRecord): { label: string; value: string }[] {
    const item = itemSourceData(record);
    if (vehicleItemStatistics(item as ItemVehicleDefinition).length) return [];
    const rows: { label: string; value: string }[] = [];
    if (typeof item['value'] === 'number') rows.push({ label: 'Cost', value: `${(item['value'] / 100).toLocaleString('en-US')} gp` });
    if (typeof item['weight'] === 'number') rows.push({ label: 'Weight', value: `${item['weight'].toLocaleString('en-US')} lb.` });
    return rows;
  }
  private append(sheet: ExportedCharacter, item: InventoryItem) {
    item.allowMultiples = this.stackable;
    item.count = this.stackable && Number.isFinite(this.quantity) ? Math.max(0, Math.floor(this.quantity)) : 1;
    (sheet.inventory ??= []).push(item);
    if (this.asContainer) setContainer(sheet, item, true);
    this.catalogAdded++;
    this.view.markForCheck();
    this.edited.emit();
  }
  async add(record: ContentRecord) {
    const revision = this.catalog.revision(), sheet = this.sheet();
    if (!revision || this.adding || this.pendingSpellItem) return;
    this.adding = true; this.error = '';
    try {
      const item = await createInventoryEntry(this.library.cache, record, revision);
      if (this.disposed || this.sheet() !== sheet) return;
      if (item.entity?.item.spellScrollLevel != null && !item.entity.attachedSpells?.length) {
        this.pendingSpellItem = item;
      } else {
        this.append(sheet, item);
      }
    } catch (error) { this.error = String(error); }
    finally { this.adding = false; this.view.markForCheck(); }
  }
  addCustom() {
    const name = this.customName.trim(); if (!name || this.adding || !this.customValueValid) return;
    const type = this.library.filteredTypes().find(type => type.key === this.customType);
    if (this.customType && !type) return;
    const item: InventoryItem = { editorId: newEditorId(), name, source: 'Custom', isDummy: true, uses: [], notes: [] };
    setCustomItemDescription(item, this.customDescription);
    if (this.customValue != null) item.entity!.item.value = this.customValue;
    if (type) {
      item.entity!.itemType = type.name;
      item.entity!.item.type = itemTypeUid(type);
    }
    this.append(this.sheet(), item);
    this.customName = ''; this.customDescription = ''; this.customValue = null; this.customType = '';
  }
}
