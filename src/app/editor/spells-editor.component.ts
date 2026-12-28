import { WizardOriginComponent } from './wizard-origin.component';
import { ConfigurationHelpComponent } from './configuration-help.component';
import { ResourceLinksEditorComponent } from './resource-links-editor.component';
import { higherLevelEntries } from '../entries/entry-compatibility';
import { spellDefinition, spellRecordClasses } from '../content/spell-adapter';
import { EditorCombatIndex } from './editor-combat-index';
import { searchComparator } from '../search-ranking';
import { progressiveRowLimit } from './progressive-rows';
import { EDITOR_ROW_BATCH } from './editor-pages';
import { ActiveViewDirective } from '../active-view.directive';
import { EditorEntryRowComponent } from './editor-entry-row.component';
import { CatalogResultRowComponent } from './catalog-result-row.component';
import { SpellFilterSectionComponent } from '../spell-filter-section.component';
import { SpellFiltersComponent } from '../spell-filters.component';
import { individualSourceBooks, matchesSourceBooks } from '../content/source-book-selection';
import { SPELL_SCHOOLS, SpellSchool, matchesSpellSchool, shortSpellSchoolLabel, SpellCastingTime, matchesCastingTime } from '../models/spell-metadata';
import { spellSourceCounts, spellListLabel, copySpellToList, SpellCatalogFilter, SpellList, matchesSpell, matchesSpellTraits, spellIdentity, spellPublication, spellRequiresConcentration, spellSnapshot } from './spell-selection';
import { ListControlsComponent } from '../list-controls.component';
import { DescriptionDialogComponent } from './description-dialog.component';
import { CombatBookmarkComponent } from './combat-bookmark.component';
import { UiIconComponent } from '../ui-icon.component';
import { newEditorId, targetSourceName } from './editor-identity';
import { computed, ElementRef, viewChild, ChangeDetectorRef, Component, DoCheck, OnDestroy, inject, input, output, signal, ChangeDetectionStrategy } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IndexedDbContentCache } from '../content/content-cache';
import { ContentRecord, ImportRevision } from '../content/content.model';
import { ExportedCharacter, SpellEntryFull } from '../models/character.model';
import { EntryRendererComponent } from '../entries/entry-renderer.component';
import { CharacterHelpersService } from '../sheet/character-helpers.service';
import { FeatureSourcePickerComponent } from './feature-source-picker.component';
import { EntryAnnotationsComponent } from './entry-annotations.component';
import { SourceBookFilterService } from './source-book-filter.service';
import { SourceBookFilterComponent } from './source-book-filter.component';
import { CatalogDialogComponent } from './catalog-dialog.component';
import { RemoveEntryDialogComponent } from './remove-entry-dialog.component';
import { CatalogQuery, EditorCatalog } from './editor-catalog';
import { contentReference } from './editor-content-helpers';
import { SpellDetailsComponent } from '../sheet/spell-details.component';
import { SpellEffectFilter, matchesSpellEffects, spellEffectFilterCount } from '../content/spell-effects';
import { spellCastingStats } from './spell-source-stats';

@Component({
  providers: [EditorCombatIndex],
  selector: 'app-editor-spells',
  imports: [ActiveViewDirective, WizardOriginComponent, ConfigurationHelpComponent, NgTemplateOutlet, ResourceLinksEditorComponent, SpellFilterSectionComponent, SpellFiltersComponent, SpellDetailsComponent, EditorEntryRowComponent, CatalogResultRowComponent, ListControlsComponent, DescriptionDialogComponent, CombatBookmarkComponent, UiIconComponent, FormsModule, RouterLink, EntryRendererComponent, EntryAnnotationsComponent, CatalogDialogComponent, SourceBookFilterComponent, RemoveEntryDialogComponent, FeatureSourcePickerComponent],
  templateUrl: './spells-editor.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./editor.css', './editor-feature-fields.css', './editor-spell-filters.css'],
})
export class SpellsEditorComponent implements OnDestroy, DoCheck {
  readonly higherLevelEntries = higherLevelEntries;
  // IndexedDB returns fresh objects on every scan. Validate once per record during sorting
  // and rendering, without retaining records that fall outside the results page.
  private readonly definitions = new WeakMap<ContentRecord, ReturnType<typeof spellDefinition>>();
  definition(record: ContentRecord) {
    const cached = this.definitions.get(record);
    if (cached) return cached;
    const value = spellDefinition(record);
    this.definitions.set(record, value);
    return value;
  }
  private readonly combatIndex = inject(EditorCombatIndex);
  readonly sheet = input.required<ExportedCharacter>();
  setConcentrationReminder(enabled: boolean) {
    const character = this.sheet().character;
    if (character) { character.concentrationReminderEnabled = enabled; this.change(); }
  }
  readonly edited = output<void>();
  private readonly cache = new IndexedDbContentCache();
  private readonly catalog = new EditorCatalog(this.cache);
  readonly results = this.catalog.results;
  readonly revision = this.catalog.revision;
  readonly total = this.catalog.total;
  readonly loading = this.catalog.loading;
  readonly message = this.catalog.message;
  readonly pageSize = this.catalog.pageSize;
  get offset() { return this.catalog.offset; }
  set offset(value: number) { this.catalog.offset = value; }
  readonly openSources = output<void>();
  readonly adding = signal(false);
  readonly classNames = signal<string[]>([]);
  readonly catalogLevels = signal<number[]>([]);
  readonly catalogSchools = signal<readonly typeof SPELL_SCHOOLS[number][]>([]);
  readonly catalogPublications = signal<string[]>([]);
  readonly levels = Array.from({ length: 10 }, (_, level) => level);
  readonly expanded = new Set<SpellEntryFull>();
  readonly sourceBooks = inject(SourceBookFilterService);
  private readonly view = inject(ChangeDetectorRef);
  readonly helpers = inject(CharacterHelpersService);
  private destroyed = false;
  selectedSource: string | undefined;
  sourceFilter = 'ALL';
  readonly preparationOptions = [
    { list: 'PREPARED', label: 'Prepared' },
    { list: 'SPELLBOOK', label: 'In Spellbook' },
  ] as const;
  readonly preparationValues = [
    { label: 'All', value: null },
    { label: 'Yes', value: true },
    { label: 'No', value: false },
  ] as const;
  displayedPreparation: Record<'PREPARED' | 'SPELLBOOK', boolean | null> = { PREPARED: null, SPELLBOOK: null };
  displayedLevels: number[] = [];
  displayedCastingTimes: SpellCastingTime[] = [];
  displayedSchools: SpellSchool[] = [];
  displayedPublications: string[] = [];
  displayedEffects: SpellEffectFilter = {};
  displayedTraits: Pick<SpellCatalogFilter, 'ritual' | 'concentration'> = { ritual: null, concentration: null };
  private readonly classLabels = new WeakMap<ContentRecord, string>();
  spellClasses(record: ContentRecord) {
    const cached = this.classLabels.get(record);
    if (cached !== undefined) return cached;
    const label = [...new Set(spellRecordClasses(record).map(entry => entry.name))].join(', ');
    this.classLabels.set(record, label);
    return label;
  }
  readonly concentration = spellRequiresConcentration;
  castingStats(sourceName?: string) { return spellCastingStats(this.sheet(), sourceName, this.helpers); }
  readonly shortSchoolLabel = shortSpellSchoolLabel;
  filter: SpellCatalogFilter = { search: '', classes: [], levels: [] };
  customName = '';
  customLevel = 0;
  customDescription = '';
  readonly catalogOpen = signal(false);
  readonly covered = input(false);
  readonly listActive = computed(() => !this.catalogOpen() && !this.covered());
  catalogAdded = 0;
  pendingRemoval?: SpellEntryFull;

  openCatalog() {
    this.catalogAdded = 0; this.catalogOpen.set(true);
    return this.catalog.ensureLoaded(() => this.refreshContent());
  }

  private readonly moreRows = viewChild<ElementRef<HTMLElement>>('moreRows');
  readonly rowLimit = progressiveRowLimit(computed(() => this.listActive() ? this.moreRows() : undefined), 'scroll');
  resetRows() { this.rowLimit.set(EDITOR_ROW_BATCH); }
  showMore() { this.rowLimit.update(n => n + EDITOR_ROW_BATCH); }

  constructor() {
    this.sourceBooks.watchFilters(() => {
      if (this.catalogOpen()) void this.refreshContent();
      else this.catalog.invalidate();
    }, { skipInitial: true });
  }

  get sources() { return (this.sheet().character?.featureSources ?? []).filter(source => source.isSpellcastingSource && source.name?.trim()); }
  get orphanSources() {
    return [...new Set(this.spells.map(spell => spell.castingSourceName ?? ''))]
      .filter(name => !this.sources.some(source => source.name === name));
  }
  get targetSource() {
    return targetSourceName(this.sources, this.selectedSource);
  }
  get spells() { return this.sheet().spells ?? []; }
  private counts?: ReturnType<typeof spellSourceCounts>;
  private index?: {
    spells: SpellEntryFull[]; length: number;
    memberships: Map<string, Map<string, SpellEntryFull>>;
    managed: SpellEntryFull[];
    added: Set<string>;
  };
  // The draft is edited in place, including by nested annotation editors. Rebuild
  // once per check rather than relying on signal/reference changes alone.
  ngDoCheck() { this.combatIndex.clear(); this.index = undefined; this.counts = undefined; }
  private get spellIndex() {
    const spells = this.spells;
    if (this.index?.spells === spells && this.index.length === spells.length) return this.index;
    this.counts = undefined;
    const memberships = new Map<string, Map<string, SpellEntryFull>>();
    const entries = new Map<string, SpellEntryFull>(), added = new Set<string>();
    for (const spell of spells) {
      const identity = spellIdentity(spell), previous = entries.get(identity);
      let lists = memberships.get(identity);
      if (!lists) { lists = new Map(); memberships.set(identity, lists); }
      if (spell.listType && !lists.has(spell.listType)) lists.set(spell.listType, spell);
      if (!previous || spell.listType === 'KNOWN' || (previous.listType === 'PREPARED' && spell.listType === 'SPELLBOOK')) entries.set(identity, spell);
      added.add(JSON.stringify([spell.castingSourceName ?? '', spell.contentReference
        ? ['key', spell.contentReference.key] : ['name', spell.name, spell.source]]));
    }
    return this.index = { spells, length: spells.length, memberships, managed: [...entries.values()], added };
  }
  get sourceSpellCounts() {
    this.spellIndex;
    return this.counts ??= spellSourceCounts(this.spells, this.sources, this.orphanSources);
  }
  get showSpellbook() { return this.sources.some(source => source.useSpellbook) || this.spells.some(spell => spell.listType === 'SPELLBOOK'); }
  get managedSpells() {
    return this.spellIndex.managed;
  }
  get displayedPublicationOptions() {
    return individualSourceBooks([...this.managedSpells.map(spellPublication), ...this.displayedPublications]).sort();
  }
  get preparationFilterCount() {
    return Number(this.displayedPreparation.PREPARED !== null) + Number(this.displayedPreparation.SPELLBOOK !== null);
  }
  get displayedFilterCount() {
    return this.preparationFilterCount + this.displayedSchools.length + this.displayedCastingTimes.length
      + this.displayedLevels.length + this.displayedPublications.length + spellEffectFilterCount(this.displayedEffects)
      + Number(this.displayedTraits.ritual != null) + Number(this.displayedTraits.concentration != null);
  }
  get catalogFilterCount() {
    return this.filter.classes.length + this.filter.levels.length + (this.filter.schools?.length ?? 0)
      + (this.filter.castingTimes?.length ?? 0) + (this.filter.publications?.length ?? 0) + spellEffectFilterCount(this.filter.effects)
      + Number(this.filter.ritual != null) + Number(this.filter.concentration != null);
  }
  clearDisplayedFilters() {
    this.resetRows();
    this.displayedPreparation = { PREPARED: null, SPELLBOOK: null };
    this.displayedLevels = [];
    this.displayedCastingTimes = [];
    this.displayedSchools = [];
    this.displayedPublications = [];
    this.displayedEffects = {};
    this.displayedTraits = { ritual: null, concentration: null };
  }
  get selected() {
    const query = this.listSearch.trim().toLowerCase();
    const compare = searchComparator(query);
    return this.managedSpells.filter(spell => (!query || spell.name.toLowerCase().includes(query))
      && (this.sourceFilter === 'ALL' || (spell.castingSourceName ?? '') === this.sourceFilter)
      && this.preparationOptions.every(({ list }) =>
        this.displayedPreparation[list] === null || this.displayedPreparation[list] === this.hasList(spell, list))
      && (!this.displayedLevels.length || this.displayedLevels.includes(spell.entity?.level ?? 0))
      && matchesCastingTime(spell.entity?.time, this.displayedCastingTimes)
      && matchesSpellTraits(spell.entity, this.displayedTraits)
      && matchesSpellSchool(spell.entity?.school, this.displayedSchools)
      && matchesSourceBooks(spellPublication(spell), this.displayedPublications)
      && matchesSpellEffects(spell.entity, this.displayedEffects))
      .sort((a, b) => compare(a.name, b.name)
        || (a.entity?.level ?? 0) - (b.entity?.level ?? 0) || a.name.localeCompare(b.name));
  }
  label(list: string) { return spellListLabel(list as SpellList); }
  listSearch = '';
  toggleClass(name: string) {
    this.filter.classes = this.filter.classes.includes(name)
      ? this.filter.classes.filter(value => value !== name) : [...this.filter.classes, name];
    this.filterChanged();
  }
  clearCatalogFilters() {
    this.filter = { search: '', classes: [], levels: [], schools: [] };
    this.filterChanged();
  }
  count(list: SpellList) { return this.spells.filter(spell => spell.listType === list && (this.sourceFilter === 'ALL' || (spell.castingSourceName ?? '') === this.sourceFilter)).length; }
  setSource(name: string) {
    this.resetRows();
    this.sourceFilter = name;
    if (name === '' || this.sources.some(source => source.name === name)) this.selectedSource = name;
  }
  hasList(spell: SpellEntryFull, list: SpellList) { return this.spellIndex.memberships.get(spellIdentity(spell))?.has(list) ?? false; }
  hasBookRows(rows: readonly SpellEntryFull[]) {
    return this.showSpellbook && rows.some(spell => this.usesSpellbook(spell));
  }
  usesSpellbook(spell: SpellEntryFull) {
    return this.hasList(spell, 'SPELLBOOK') || this.sources.some(source => source.name === spell.castingSourceName && source.useSpellbook);
  }
  requiresConcentration(spell: SpellEntryFull) { return spellRequiresConcentration(spell.entity); }
  removalHint(spell: SpellEntryFull): string {
    const prepared = this.hasList(spell, 'PREPARED'), book = this.hasList(spell, 'SPELLBOOK');
    if (prepared && book) return 'Unprepare this spell and remove it from the Spellbook first';
    if (prepared) return 'Unprepare this spell before removing it from your spell list';
    if (book) return 'Remove this spell from the Spellbook first';
    return '';
  }
  change() { this.combatIndex.clear(); this.index = undefined; this.counts = undefined; this.view.markForCheck(); this.edited.emit(); }
  toggle(spell: SpellEntryFull) {
    const identity = spellIdentity(spell), row = this.managedSpells.find(entry => spellIdentity(entry) === identity) ?? spell;
    this.expanded.has(row) ? this.expanded.delete(row) : this.expanded.add(row);
  }
  preparedEntry(spell: SpellEntryFull) { return this.spellIndex.memberships.get(spellIdentity(spell))?.get('PREPARED'); }
  visibilityEntries(spell: SpellEntryFull) { return this.spells.filter(entry => spellIdentity(entry) === spellIdentity(spell)); }
  addToList(spell: SpellEntryFull, list: SpellList) {
    if (this.hasList(spell, list) || (list === 'SPELLBOOK' && !this.usesSpellbook(spell))) return;
    const copy = copySpellToList(spell, list);
    (this.sheet().spells ??= []).push(copy); this.change();
  }
  toggleMembership(spell: SpellEntryFull, list: 'PREPARED' | 'SPELLBOOK') {
    if (list === 'SPELLBOOK' && !this.usesSpellbook(spell)) return;
    const identity = spellIdentity(spell);
    const existing = this.spells.find(entry => entry.listType === list && spellIdentity(entry) === identity);
    if (existing) this.remove(existing);
    else this.addToList(spell, list);
  }
  remove(spell: SpellEntryFull) {
    if (this.spelllistRemovalBlocked(spell)) return;
    if (spell.notes?.length || spell.uses?.length) { this.pendingRemoval = spell; this.view.markForCheck(); return; }
    this.deleteSpell(spell);
  }
  confirmRemoval() {
    const spell = this.pendingRemoval; this.pendingRemoval = undefined;
    if (spell && !this.spelllistRemovalBlocked(spell)) this.deleteSpell(spell);
  }
  private spelllistRemovalBlocked(spell: SpellEntryFull) {
    return spell.listType !== 'PREPARED' && spell.listType !== 'SPELLBOOK' && !!this.removalHint(spell);
  }
  private deleteSpell(spell: SpellEntryFull) {
    const index = this.spells.indexOf(spell);
    if (index < 0) return;
    this.spells.splice(index, 1); this.expanded.delete(spell); this.change();
  }
  isAdded(record: ContentRecord, source = this.targetSource) {
    const added = this.spellIndex.added;
    return added.has(JSON.stringify([source ?? '', ['key', record.key]]))
      || added.has(JSON.stringify([source ?? '', ['name', record.name, record.publication]]));
  }
  private entry(record: ContentRecord, revision: ImportRevision, source: string | undefined): SpellEntryFull {
    return { editorId: newEditorId(), name: record.name, source: record.publication, castingSourceName: source,
      listType: 'KNOWN', userAdded: true, notes: [], uses: [], entity: spellSnapshot(record),
      contentReference: contentReference(record, revision) };
  }
  add(record: ContentRecord) {
    if (!this.targetSource) return;
    const revision = this.revision();
    if (!revision || record.kind !== 'spell' || this.isAdded(record)) return;
    (this.sheet().spells ??= []).push(this.entry(record, revision, this.targetSource)); this.catalogAdded++; this.change();
  }
  async addMatching() {
    if (!this.targetSource) return;
    const revision = this.revision(); if (!revision || this.adding()) return;
    // Capture the exact query and destination before awaiting IndexedDB. Commit only after success.
    const filter = structuredClone(this.filter); const source = this.targetSource; const sheet = this.sheet();
    const books = this.sourceBooks.selected();
    this.adding.set(true);
    try {
      const result = await this.cache.searchCategory(revision.id, ['spell'], '', 0, Number.MAX_SAFE_INTEGER,
        record => this.sourceBooks.allowsRecord(record, books) && matchesSpell(record, filter));
      if (this.destroyed || this.sheet() !== sheet || !this.sources.some(entry => entry.name === source)) return;
      const additions = result.records.filter(record => !this.isAdded(record, source)).map(record => this.entry(record, revision, source));
      (sheet.spells ??= []).push(...additions);
      this.catalogAdded += additions.length;
      if (additions.length) this.change();
      this.message.set(`Added ${additions.length} spells to your spell list${source ? ` · ${source}` : ''}. ${result.total - additions.length} already available.`);
    } catch (error) { this.message.set(`Could not add spells: ${String(error)}`); }
    finally { this.adding.set(false); }
  }
  addCustom() {
    if (!this.targetSource) return;
    const name = this.customName.trim();
    if (!name || !Number.isInteger(this.customLevel) || this.customLevel < 0 || this.customLevel > 9) return;
    if (this.spells.some(spell => spell.name === name && spell.source === 'Custom'
      && (spell.castingSourceName ?? '') === (this.targetSource ?? ''))) return;
    const spell: SpellEntryFull = { editorId: newEditorId(), name, source: 'Custom', castingSourceName: this.targetSource,
      listType: 'KNOWN', userAdded: true, notes: [], uses: [], entity: { name, source: 'Custom', level: this.customLevel,
        school: '', time: [], range: {}, components: {}, duration: [], entries: this.customDescription ? [{ text: this.customDescription }] : [] } };
    (this.sheet().spells ??= []).push(spell); this.catalogAdded++; this.customName = ''; this.customDescription = ''; this.change();
  }
  ngOnDestroy() {
    this.destroyed = true;
    this.catalog.dispose();
  }
  private refreshTask?: Promise<void>;
  refreshContent() {
    this.classNames.set([]);
    this.catalogLevels.set([]); this.catalogSchools.set([]); this.catalogPublications.set([]);
    const books = this.sourceBooks.selected();
    return this.refreshTask = this.catalog.refresh(
      'Import content to browse spells. Saved spells remain available without the catalog.',
      () => this.catalogQuery(),
      async (revision, isCurrent) => {
        const classes = new Set<string>(), levels = new Set<number>(), schools = new Set<SpellSchool>(), publications = new Set<string>();
        // Collect filter options without retaining the entire spell catalog.
        await this.cache.searchCategory(revision.id, ['spell'], '', 0, 0, record => {
          if (!this.sourceBooks.allowsRecord(record, books)) return false;
          publications.add(record.publication || 'Unknown');
          spellRecordClasses(record).filter(entry => this.sourceBooks.allows(entry.source ?? record.publication, books)).forEach(entry => classes.add(entry.name));
          const definition = spellDefinition(record);
          levels.add(definition.level);
          const school = SPELL_SCHOOLS.find(option => matchesSpellSchool(definition.school, [option.value]));
          if (school) schools.add(school.value);
          return false;
        }, undefined, isCurrent);
        if (isCurrent()) {
          // Keep active choices visible and reversible even when the current book scope
          // has no matching spells. Refreshing content must not change user filters.
          this.filter.classes.forEach(name => classes.add(name));
          this.filter.levels.forEach(level => levels.add(level));
          this.filter.schools?.forEach(school => schools.add(school));
          this.classNames.set([...classes].sort()); this.catalogLevels.set([...levels].sort((a, b) => a - b));
          this.catalogSchools.set(SPELL_SCHOOLS.filter(school => schools.has(school.value)));
          this.catalogPublications.set(individualSourceBooks([...publications, ...(this.filter.publications ?? [])]).sort());
        }
      },
    );
  }
  searchChanged() { this.catalog.scheduleSearch(() => this.catalogQuery()); }
  filterChanged() {
    this.offset = 0;
    return this.catalog.search(this.catalogQuery());
  }
  async searchContent() {
    if (!this.catalog.revision() && !this.catalog.loading()) return this.refreshContent();
    await this.refreshTask;
    return this.catalog.search(this.catalogQuery());
  }
  nextPage(direction: number) { void this.catalog.nextPage(direction, this.catalogQuery()); }
  private catalogQuery(): CatalogQuery {
    const books = this.sourceBooks.selected();
    const filter = structuredClone(this.filter);
    return {
      kinds: ['spell'],
      order: (a, b) => this.definition(a).level - this.definition(b).level,
      search: filter.search,
      includes: record => this.sourceBooks.allowsRecord(record, books) && matchesSpell(record, filter),
    };
  }
}
