import { ItemSpellChoiceComponent } from './item-spell-choice.component';
import { EditorListHeaderComponent } from './editor-list-header.component';
import { ItemContainerControlsComponent } from './item-container-controls.component';
import { isContainer, removeInventoryLayoutItem } from '../models/inventory-layout';
import { itemTypeUid } from '../content/item.model';
import { EquipmentDetailsComponent } from '../sheet/equipment-details.component';
import { equipmentDescriptionEntries } from '../sheet/equipment-presentation';
import { EditorCombatIndex } from './editor-combat-index';
import { rankSearchResults } from '../search-ranking';
import { EditorEntryRowComponent } from './editor-entry-row.component';
import { ListControlsComponent } from '../list-controls.component';
import { DescriptionDialogComponent } from './description-dialog.component';
import { CombatBookmarkComponent } from './combat-bookmark.component';
import { ChangeDetectorRef, Component, DoCheck, ElementRef, viewChild, inject, input, output, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExportedCharacter, InventoryItem, Entry } from '../models/character.model';
import { EntryAnnotationsComponent } from './entry-annotations.component';
import { RemoveEntryDialogComponent } from './remove-entry-dialog.component';
import { UiIconComponent } from '../ui-icon.component';
import { ItemCatalogComponent } from './item-catalog.component';
import { setCustomItemDescription } from './item-selection';
import { progressiveRowLimit } from './progressive-rows';
import { ItemCatalogState } from './item-catalog-state';
import { ContentRecord } from '../content/content.model';

@Component({
  providers: [EditorCombatIndex, ItemCatalogState],
  selector: 'app-editor-items',
  imports: [ItemSpellChoiceComponent, EditorListHeaderComponent, ItemContainerControlsComponent, EquipmentDetailsComponent, EditorEntryRowComponent, ListControlsComponent, DescriptionDialogComponent, CombatBookmarkComponent, FormsModule, EntryAnnotationsComponent, RemoveEntryDialogComponent, UiIconComponent, ItemCatalogComponent],
  templateUrl: './items-editor.component.html', changeDetection: ChangeDetectionStrategy.Eager,
 styleUrls: ['./editor.css', './editor-feature-fields.css', './editor-annotations.css'],
})
export class ItemsEditorComponent implements DoCheck {
  readonly library = inject(ItemCatalogState);
  private readonly moreRows = viewChild<ElementRef<HTMLElement>>('moreRows');
  readonly rowLimit = progressiveRowLimit(this.moreRows);
  readonly invalidValues = new Set<InventoryItem>();
  typeValue(type: ContentRecord) { return itemTypeUid(type); }
  hasType(item: InventoryItem) { return this.library.filteredTypes().some(type => this.typeValue(type) === item.entity?.item.type); }
  setType(item: InventoryItem, value: string) {
    const type = this.library.filteredTypes().find(type => this.typeValue(type) === value);
    if (!item.isDummy || (value && !type)) return;
    item.entity ??= { item: { name: item.name, source: item.source || 'Custom' } };
    if (type) { item.entity.item.type = this.typeValue(type); item.entity.itemType = type.name; }
    else { delete item.entity.item.type; delete item.entity.itemType; }
    this.change();
  }
  setValue(item: InventoryItem, value: number | null) {
    if (!item.isDummy) return;
    if (value != null && (!Number.isSafeInteger(value) || value < 0)) {
      this.invalidValues.add(item); return;
    }
    this.invalidValues.delete(item);
    item.entity ??= { item: { name: item.name, source: item.source || 'Custom' } };
    if (value == null) delete item.entity.item.value;
    else item.entity.item.value = value;
    this.change();
  }
  ngDoCheck() { this.combatIndex.clear(); }
  private readonly combatIndex = inject(EditorCombatIndex);
  readonly sheet = input.required<ExportedCharacter>();
  readonly edited = output<void>();
  private readonly view = inject(ChangeDetectorRef);
  readonly expanded = new Set<InventoryItem>();
  catalogOpen = false;
  listSearch = '';
  pendingRemoval?: InventoryItem;
  isContainer(item: InventoryItem) { return isContainer(this.sheet(), item); }
  get items() { return this.sheet().inventory ?? []; }
  get filteredItems() {
    const search = this.listSearch.trim().toLowerCase();
    if (!search) return this.items;
    return rankSearchResults(this.items.filter(item => item.name.toLowerCase().includes(search)), search, item => item.name);
  }
  change() { this.combatIndex.clear(); this.view.markForCheck(); this.edited.emit(); }
  toggle(item: InventoryItem) {
    if (this.expanded.delete(item)) return;
    this.expanded.add(item);
    if (item.isDummy) void this.library.ensureTypes();
  }
  openCatalog() { this.catalogOpen = true; }
  entries(item: InventoryItem): Entry[] { return equipmentDescriptionEntries(item.entity); }
  descriptionEntries(item: InventoryItem): Entry[] {
    const rules = [...item.entity?.properties ?? [], ...item.entity?.masteries ?? []].flatMap(rule =>
      rule.entry ? [{ type: 'entries' as const, name: rule.name, entries: [rule.entry] }] : []);
    return [...this.entries(item), ...rules];
  }
  description(item: InventoryItem): string {
    const entries: unknown[] = this.entries(item);
    return entries.map(entry => typeof entry === 'string' ? entry
      : entry && typeof entry === 'object' && 'text' in entry && typeof entry.text === 'string' ? entry.text : '').join('\n\n');
  }
  setDescription(item: InventoryItem, text: string) {
    setCustomItemDescription(item, text);
    this.change();
  }
  setCount(item: InventoryItem, value: number) { item.count = Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0; this.change(); }
  setStackable(item: InventoryItem, enabled: boolean) {
    item.allowMultiples = enabled;
    if (enabled) item.count ??= 1;
    this.change();
  }
  remove(item: InventoryItem) {
    if (item.uses?.length || item.notes?.length) this.pendingRemoval = item;
    else this.deleteItem(item);
  }
  confirmRemoval() { const item = this.pendingRemoval; this.pendingRemoval = undefined; if (item) this.deleteItem(item); }
  private deleteItem(item: InventoryItem) {
    const index = this.items.indexOf(item); if (index < 0) return;
    removeInventoryLayoutItem(this.sheet(), item);
    this.sheet().inventory!.splice(index, 1); this.expanded.delete(item); this.change();
  }
}
