import { WizardCompendiumComponent } from './wizard-compendium.component';
import { seedWizardIdentity } from './wizard-seed';
import { NgTemplateOutlet } from '@angular/common';
import { spellRecordClasses } from '../content/spell-adapter';
import { subclassChoices } from '../content/class-compatibility';
import { rankSearchResults, suggestedFirst } from '../search-ranking';
import { UiIconComponent } from '../ui-icon.component';
import { InfoButtonComponent } from '../info-button.component';
import { changedResourceCosts, groupWizardReview, REVIEW_ACTION_LABELS, wizardReviewValues } from './wizard-review';
import { WIZARD_CHOICE_PAGES, WIZARD_MANUAL_AREAS, wizardFollowUps } from './wizard-guidance';
import { EditorPage } from './editor-pages';
import { isCompleteSelection } from '../rules/spell-choice';
import { CapitalizeFirstPipe } from '../capitalize-first-pipe';
import { AfterRenderRef, Component, ElementRef, Injector, OnDestroy, OnInit, afterNextRender, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IndexedDbContentCache } from '../content/content-cache';
import { ContentRecord, ImportRevision, normalize } from '../content/content.model';
import { AbilityScores, ExportedCharacter, WizardHpMode } from '../models/character.model';
import { CatalogDialogComponent } from './catalog-dialog.component';
import { SourceBookFilterComponent } from './source-book-filter.component';
import { SourceBookFilterService } from './source-book-filter.service';
import { PrefillChange, readWizardValue, WizardClass, WizardState } from './wizard-prefill';
import { WIZARD_SECTIONS, WizardChoice, WizardHpContribution, matchesSubclass, previewClassWizard } from './class-wizard-preview';
import { applyAbilityBonuses } from '../models/ability-score-bonuses';
import { AbilityBonusEditorComponent } from './ability-bonus-editor.component';
import { WizardBonusEdit, wizardBonuses } from './wizard-ability-bonuses';
import { AbilityScoreGridComponent } from './ability-score-grid.component';
import { DEFENSE_ABILITIES, validateBasicInfo } from './basic-info';
import { SearchableSelectComponent, SelectOption } from './searchable-select.component';
import { activeContentRevision } from './active-content-revision';
import { WizardResourcesComponent } from './wizard-resources.component';
import { seedResourceImports } from './wizard-resources';

@Component({
  selector: 'app-class-wizard',
  imports: [WizardCompendiumComponent, AbilityBonusEditorComponent, AbilityScoreGridComponent, NgTemplateOutlet, WizardResourcesComponent, InfoButtonComponent, UiIconComponent, FormsModule, RouterLink, CatalogDialogComponent, SourceBookFilterComponent, SearchableSelectComponent, CapitalizeFirstPipe],
  templateUrl: './class-wizard.component.html',
  styleUrls: ['./editor.css', './editor-spell-filters.css'],
})
export class ClassWizardComponent implements OnInit, OnDestroy {
  readonly sheet = input.required<ExportedCharacter>();
  readonly applied = output<ExportedCharacter>();
  readonly editRequested = output<EditorPage>();
  readonly closed = output<void>();
  readonly loading = signal(true);
  readonly error = signal('');
  readonly revision = signal<ImportRevision | null>(null);
  readonly proposal = signal<ReturnType<typeof previewClassWizard> | null>(null);
  private readonly acceptedLinks = new Map<string, string[]>();
  readonly ambiguousCosts = computed(() => this.proposal()?.resourceSuggestions.filter(link => link.options) ?? []);
  costDialog = false;
  private reviewedCosts = '';
  private costSignature() {
    return JSON.stringify(this.ambiguousCosts().map(link => [link.id, link.options?.map(pool => pool.id)]));
  }
  closeCosts() {
    this.reviewedCosts = this.costSignature();
    this.costDialog = false;
  }
  toggleResourceLink(id: string, pool: string) {
    const link = this.ambiguousCosts().find(item => item.id === id);
    if (!link?.options) return;
    this.acceptedLinks.set(id, link.options.filter(option => option.selected !== (option.id === pool)).map(option => option.id));
    this.rebuild();
  }
  private readonly bonusEdits = new Map<string, WizardBonusEdit>();
  readonly bonuses = computed(() => {
    const sheet = this.proposal()?.sheet;
    return sheet ? wizardBonuses(sheet) : [];
  });
  readonly pendingBonuses = computed(() => this.bonuses().filter(bonus => bonus.pending));
  readonly bonusTotals = computed(() => {
    const totals = this.proposal()?.sheet.character?.abilityScores;
    return this.abilities.filter(({ key }) => totals && totals[key] !== this.scores()[key]);
  });
  readonly expandedBonuses = new Map<string, boolean>();
  editBonus(id: string) {
    const state = this.proposal()!.sheet.abilityBonuses!;
    this.bonusEdits.set(id, structuredClone({ choice: state.choices[id], custom: state.custom[id] }));
    this.expandedBonuses.set(id, true);
    this.rebuild();
  }
  openBonus(id: string) {
    this.expandedBonuses.set(id, true);
    this.goToStage(2);
    this.focusStage(id);
  }
  readonly costGroups = computed(() => {
    const proposal = this.proposal();
    return proposal ? changedResourceCosts(this.sheet(), proposal.sheet) : [];
  });
  readonly customLosses = computed(() => this.proposal()?.changes.flatMap(change => {
    const [kind, id] = change.path;
    const species = kind === 'species' ? this.sheet().species : undefined;
    const fields = (change.removedCustomData ?? []).map(field =>
      ({uses:'use trackers', resourceLinks:'resource links', notes:'notes'})[field]);
    const key = species ? 'species:' + (species.contentReference?.key ?? species.name)
      : kind === 'features' ? 'feature:' + id : undefined;
    if (key && this.sheet().abilityBonuses?.custom[key] && !this.proposal()?.sheet.abilityBonuses?.custom[key]) {
      fields.push('stat bonuses');
    }
    return fields.length ? [(species?.name ?? change.label) + ' · ' + fields.join(', ')] : [];
  }) ?? []);
  get needsManualReview() { return this.pendingCount() > 0; }
  readonly pendingCount = computed(() => this.pendingBonuses().length + (this.proposal()?.unresolved.length ?? 0)
    + (this.proposal()?.warnings.length ?? 0));
  readonly reviewItems = computed(() => {
    const proposal = this.proposal();
    return proposal ? groupWizardReview(proposal.changes, this.sheet(), proposal.sheet) : [];
  });
  readonly reviewActionLabels = REVIEW_ACTION_LABELS;
  readonly reviewValues = computed(() => {
    const proposal = this.proposal();
    return new Map(proposal?.changes.map(change => [JSON.stringify(change.path), { ...wizardReviewValues(change, this.sheet(), proposal.sheet, proposal.values), contentKey: this.reviewKey(change) }]) ?? []);
  });
  readonly reviewSummary = computed(() => {
    const before = this.sheet(), after = this.proposal()?.sheet;
    return [
      { label: 'Class Levels', before: before.character?.level ?? 0, after: after?.character?.level ?? 0 },
      { label: 'Maximum HP', before: before.character?.maxHp ?? 0, after: after?.character?.maxHp ?? 0 },
      { label: 'Features', before: before.features?.length ?? 0, after: after?.features?.length ?? 0 },
      { label: 'Spell Entries', before: before.spells?.length ?? 0, after: after?.spells?.length ?? 0 },
    ];
  });
  readonly followUps = computed(() => wizardFollowUps(this.proposal()?.sheet ?? this.sheet()));
  readonly manualAreas = WIZARD_MANUAL_AREAS;
  readonly choiceEditorPages = WIZARD_CHOICE_PAGES;
  readonly retainedEdits = computed(() => {
    const edits = this.proposal()?.changes.filter(change => change.action === 'Keep'
      && ['existing', 'edited', 'protected'].includes(change.keepReason ?? '')) ?? [];
    // Show protected HP first so the difference from calculated HP is apparent.
    return edits.sort((a, b) => Number(b.path[1] === 'maxHp') - Number(a.path[1] === 'maxHp')).map(change => {
      const value = this.changeValues(change.path)!;
      const current = value.after === change.label ? change.label : change.label + ' · ' + value.after;
      return value.suggested ? current + ' (wizard suggests ' + value.suggested + ')' : current;
    });
  });
  readonly sections = WIZARD_SECTIONS;
  readonly hpModes = [
    { value: 'average', label: 'Average' },
    { value: 'max', label: 'Max' },
    { value: 'max-minus-two', label: 'Max − 2' },
  ] as const;

  get hpMode() { return this.state.options['hp'] === false ? 'keep' : this.state.hpMode ?? 'average'; }

  hasSavedExtraHp = false;
  extraHpEnabled = false;
  private previousExtraHp?: number;

  toggleExtraHp(enabled: boolean) {
    this.extraHpEnabled = enabled;
    if (!enabled) this.previousExtraHp = this.state.extraHpPerLevel;
    this.state.extraHpPerLevel = enabled ? this.previousExtraHp : undefined;
    this.rebuild();
  }

  setHpMode(mode: typeof this.hpMode) {
    this.state.options['hp'] = mode !== 'keep';
    if (mode !== 'keep') this.state.hpMode = mode;
    this.rebuild();
  }

  hpLevelNumbers(selection: WizardClass) {
    return Array.from({ length: Math.min(20, selection.level) }, (_, index) => index + 1);
  }

  setHpLevelMode(selection: WizardClass, level: number, mode: WizardHpMode | '') {
    if (mode) {
      (selection.hpLevels ??= {})[level] = { mode, value: selection.hpLevels?.[level]?.value };
    } else delete selection.hpLevels?.[level];
    this.rebuild();
  }

  setHpLevelValue(selection: WizardClass, level: number, value: number | null) {
    const setting = selection.hpLevels?.[level];
    if (setting) setting.value = value ?? undefined;
    this.rebuild();
  }
  readonly sourceBooks = inject(SourceBookFilterService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private focusRequest: AfterRenderRef | undefined;
  private readonly cache = new IndexedDbContentCache();
  readonly records = new Map<string, ContentRecord>();
  readonly reading = signal<{record: ContentRecord; revision: ImportRevision; subclass?: ContentRecord} | null>(null);
  private readonly namedChoices = new Map<string, ContentRecord[]>();

  // Only skills and tools can be proficiency choices without a content key.
  bookRecord(value?: string, ownerKey?: string) {
    if (!value) return;
    if (value.startsWith('existing:')) {
      const feature = this.sheet().features?.find(row => row.editorId === value.slice(9));
      if (feature?.contentReference?.sourceIdentity !== this.revision()?.sourceIdentity) return;
      return this.records.get(feature?.contentReference?.key ?? '');
    }
    const exact = this.records.get(value);
    if (exact) return exact;
    const matches = this.namedChoices.get(normalize(value))?.filter(r => this.sourceBooks.allowsRecord(r));
    if (!matches?.length) return;
    if (matches.length === 1) return matches[0];
    const source = ownerKey && this.records.get(ownerKey)?.publication;
    const local = matches.filter(record => record.publication === source);
    return local.length === 1 ? local[0] : undefined;
  }

  private reviewKey(change: PrefillChange) {
    const sheet = change.action === 'Remove' ? this.sheet() : this.proposal()?.sheet;
    if (!sheet) return;
    const value = readWizardValue(sheet, change.path) as { contentReference?: {key: string; sourceIdentity: string}; contentKey?: string } | undefined;
    if (value?.contentReference?.sourceIdentity && value.contentReference.sourceIdentity !== this.revision()?.sourceIdentity) return;
    return value?.contentReference?.key ?? value?.contentKey;
  }

  readEntry(event: MouseEvent, record: ContentRecord, classKey?: string) {
    event.preventDefault();
    event.stopPropagation();
    const revision = this.revision();
    if (!revision) return;
    const owner = classKey && this.records.get(classKey);
    if (owner && owner.kind === 'class' && record.kind === 'subclass') {
      this.reading.set({record: owner, revision, subclass: record});
      return;
    }
    const key = record.kind === 'class'
      ? this.state.classes.find(selection => selection.classKey === record.key)?.subclassKey
      : undefined;
    this.reading.set({record, revision, subclass: key ? this.records.get(key) : undefined});
  }

  // Imported records remain unchanged inside the wizard. Reuse validated spell memberships across UI checks.
  private readonly spellMemberships = new WeakMap<ContentRecord, ReturnType<typeof spellRecordClasses>>();
  state: WizardState = { revisionId: '', classes: [], answers: {}, options: {}, baseline: [], protectedPaths: [] };
  readonly steps = ['Base Stats', 'Classes & Species', 'Choices', 'Review'];
  readonly abilities = DEFENSE_ABILITIES;
  private readonly scoreEdits = signal<AbilityScores>({});
  readonly originalScores = computed(() => {
    const sheet = this.sheet();
    return sheet.abilityBonuses?.enabled ? sheet.abilityBonuses.base : sheet.character?.abilityScores ?? {};
  });
  readonly scores = computed(() => ({ ...this.originalScores(), ...this.scoreEdits() }));
  readonly scoresValid = computed(() => this.abilities.every(({ key }) => this.validScore(this.scores()[key])));
  readonly changedScores = computed(() => this.abilities.filter(({ key }) => this.scores()[key] !== this.originalScores()[key]));
  // Overlay just the edited scores. Preview and cancel must leave the input sheet intact.
  scoreDraft(sheet = this.sheet()) {
    const draft = { ...sheet, character: { ...sheet.character, abilityScores: this.scores() } };
    if (sheet.abilityBonuses?.enabled) {
      draft.abilityBonuses = { ...sheet.abilityBonuses, base: this.scores() };
      applyAbilityBonuses(draft);
    }
    return draft;
  }
  readonly effectiveScores = computed(() => this.scoreDraft(this.proposal()?.sheet).character.abilityScores);
  validScore(score?: number) { return Number.isSafeInteger(score) && score! >= 0; }
  setScore(key: keyof AbilityScores, value: number | null) {
    this.scoreEdits.update(edits => ({ ...edits, [key]: value ?? undefined }));
  }

  private readonly currentStage = signal(0);
  get stage() { return this.currentStage(); }
  set stage(value: number) { this.currentStage.set(value); }
  choiceSearch: Record<string, string> = {};
  leaveManual = false;
  differentRevision = false;
  savedRevisionAvailable = false;
  private destroyed = false;
  private seededFromSheet = false;
  private readonly seededResourceImports = new Set<string>();

  constructor() {
    effect(() => {
      this.sourceBooks.selected(); this.sourceBooks.hideReprinted(); this.sourceBooks.hideReskinned();
      untracked(() => { if (this.revision()) this.rebuild(); });
    });
  }
  async ngOnInit() {
    if (this.sheet().creatorWizard) this.state = structuredClone(this.sheet().creatorWizard!);
    this.hasSavedExtraHp = this.extraHpEnabled = !!this.state.extraHpPerLevel;
    await this.loadContent();
  }
  ngOnDestroy() { this.destroyed = true; this.focusRequest?.destroy(); }
  private loadRequest = 0;
  async loadContent(useCurrent = false) {
    const request = ++this.loadRequest;
    const stale = () => this.destroyed || request !== this.loadRequest;
    this.loading.set(true); this.error.set(''); this.records.clear();
    this.reading.set(null); this.namedChoices.clear();
    try {
      const revisions = await this.cache.revisions('development-local');
      if (stale()) return;
      // The sheet holds the saved selection; state.revisionId changes when previewing another library.
      const savedRevisionId = this.sheet().creatorWizard?.revisionId;
      const saved = revisions.find(entry => entry.revision.id === savedRevisionId && entry.revision.status === 'ready')?.revision;
      this.savedRevisionAvailable = !!saved;
      const pinned = useCurrent ? undefined : saved;
      const revision = pinned ?? await activeContentRevision(this.cache);
      if (stale()) return;
      if (!revision) { this.error.set('Import content to use the wizard. Your current character stays editable.'); return; }
      const kinds = ['class', 'subclass', 'classFeature', 'subclassFeature', 'feat', 'optionalfeature', 'species', 'background', 'spell'];
      const [records, tools, skills] = await Promise.all([
        this.cache.categories(revision.id, kinds), this.cache.tools(revision.id), this.cache.categories(revision.id, ['skill']),
      ]);
      if (stale()) return;
      for (const record of [...records, ...tools]) this.records.set(record.key, record);
      for (const record of [...skills, ...tools]) {
        const name = normalize(record.name);
        const matches = this.namedChoices.get(name) ?? [];
        matches.push(record);
        this.namedChoices.set(name, matches);
      }
      const savedRevision = this.sheet().creatorWizard?.revisionId;
      this.differentRevision = !!savedRevision && savedRevision !== revision.id;
      this.revision.set(revision);
      this.state.revisionId = revision.id;
      if (!this.seededFromSheet) {
        this.seedFromSheet();
        this.seededFromSheet = true;
      }
      this.rebuild();
    } catch (error) { if (!stale()) this.error.set(String(error)); }
    finally { if (!stale()) this.loading.set(false); }
  }
  /** Opening the wizard reads the current identity without applying changes to the draft. */
  private seedFromSheet() {
    const sheet = this.sheet();
    seedWizardIdentity(sheet, this.state, this.records, () => this.spellLists);
  }
  label(key: string) {
    const record = this.records.get(key);
    if (record) return `${record.name} (${record.publication})`;
    try { const parts = JSON.parse(key); return `${parts[1]} (${parts[2]}) — content unavailable`; }
    catch { return 'Content unavailable'; }
  }
  get classes() { return [...this.records.values()].filter(record => record.kind === 'class'
    && this.sourceBooks.allowsRecord(record))
    .sort((a, b) => this.label(a.key).localeCompare(this.label(b.key))); }
  classOptions(selection: WizardClass) {
    const choices = this.classes;
    const selected = this.records.get(selection.classKey);
    return selected && !choices.some(record => record.key === selected.key) ? [selected, ...choices] : choices;
  }
  subclasses(selection: WizardClass) {
    const owner = this.records.get(selection.classKey);
    const candidates = [...this.records.values()].filter(record => matchesSubclass(record, selection.classKey, this.records)
      && (record.key === selection.subclassKey || this.sourceBooks.allowsRecord(record)));
    return (owner ? subclassChoices(candidates, owner, selection.subclassKey) : candidates)
      .sort((a, b) => this.label(a.key).localeCompare(this.label(b.key)));
  }
  get species() {
    return [...this.records.values()].filter(record => record.kind === 'species'
      && (record.key === this.state.speciesKey || this.sourceBooks.allowsRecord(record)))
      .sort((a, b) => this.label(a.key).localeCompare(this.label(b.key)));
  }
  get spellLists() { return [...new Set([...this.records.values()].filter(record => record.kind === 'spell' && this.sourceBooks.allowsRecord(record))
    .flatMap(record => this.spellClasses(record).filter(entry => this.sourceBooks.allows(entry.source ?? record.publication)).map(entry => entry.name)))].sort(); }
  private spellClasses(record: ContentRecord) {
    let memberships = this.spellMemberships.get(record);
    if (!memberships) {
      memberships = spellRecordClasses(record);
      this.spellMemberships.set(record, memberships);
    }
    return memberships;
  }
  classChoices(selection: WizardClass): SelectOption[] {
    return [{ value: '', label: 'Select a class' }, ...this.classOptions(selection).map(record => ({
      value: record.key, label: this.label(record.key), disabled: this.isTaken(record.key, selection),
    }))];
  }
  subclassChoices(selection: WizardClass): SelectOption[] {
    return [{ value: '', label: 'No subclass yet' }, ...this.subclasses(selection).map(record => ({ value: record.key, label: this.label(record.key) }))];
  }
  get spellListChoices(): SelectOption[] { return [{ value: '', label: 'No extra list' }, ...this.spellLists.map(name => ({ value: name, label: name }))]; }
  get speciesChoices(): SelectOption[] { return [{ value: '', label: 'No species' }, ...this.species.map(record => ({ value: record.key, label: this.label(record.key) }))]; }
  get backgroundChoices(): SelectOption[] {
    return [{ value: '', label: 'No background' }, { value: 'CUSTOM', label: 'Custom background' }, ...[...this.records.values()]
      .filter(record => record.kind === 'background' && (record.key === this.state.backgroundKey || this.sourceBooks.allowsRecord(record)))
      .sort((a, b) => a.name.localeCompare(b.name)).map(record => ({ value: record.key, label: this.label(record.key) }))];
  }
  get backgroundChoice() { return this.state.backgroundKey ?? (this.state.customBackgroundName !== undefined ? 'CUSTOM' : ''); }
  selectBackground(key: string) {
    this.state.backgroundKey = key && key !== 'CUSTOM' ? key : undefined;
    this.state.customBackgroundName = key === 'CUSTOM' ? '' : undefined;
    this.rebuild();
  }
  isTaken(key: string, selection: WizardClass) { return this.state.classes.some(other => other !== selection && other.classKey === key); }
  addClass() { this.state.classes.push({ selectionId: crypto.randomUUID(), classKey: '', level: 1 }); this.rebuild(); }
  private readonly classDrafts = new Map<string, WizardClass>();
  removeClass(position: number) {
    const [removed] = this.state.classes.splice(position, 1);
    if (removed?.classKey) this.classDrafts.set(removed.classKey, removed);
    this.rebuild();
  }
  moveClass(position: number, direction: number) {
    const target = position + direction;
    if (target < 0 || target >= this.state.classes.length) return;
    [this.state.classes[position], this.state.classes[target]] = [this.state.classes[target], this.state.classes[position]];
    this.rebuild();
  }
  selectClass(selection: WizardClass, key: string) {
    if (selection.classKey === key) return;
    if (selection.classKey) this.classDrafts.set(selection.classKey, structuredClone(selection));
    const saved = this.classDrafts.get(key) ?? this.sheet().creatorWizard?.classes.find(row => row.classKey === key);
    if (saved && !this.state.classes.some(row => row !== selection && row.selectionId === saved.selectionId)) {
      // Restore answers, feat slots and resource identities tied to this class.
      Object.assign(selection, structuredClone(saved), { subclassKey: saved.subclassKey,
        spellList: saved.spellList, useSpellbook: saved.useSpellbook, hpLevels: structuredClone(saved.hpLevels) });
      this.rebuild();
      return;
    }
    if (selection.classKey) selection.selectionId = crypto.randomUUID();
    delete selection.hpLevels;
    selection.classKey = key; selection.subclassKey = undefined;
    const record = this.records.get(key);
    selection.spellList = record && this.spellLists.includes(record.name) ? record.name : '';
    selection.useSpellbook = normalize(record?.name ?? '') === 'wizard';
    this.rebuild();
  }
  rebuild() {
    const revision = this.revision(); if (!revision) return;
    try {
      const preview = () => previewClassWizard(this.scoreDraft(), this.state, revision, this.records, this.sourceBooks.selected(), [],
        record => this.sourceBooks.isVisible(record), this.bonusEdits, this.acceptedLinks);
      let proposal = preview();
      const unseeded = proposal.resourceColumns.filter(column => !this.seededResourceImports.has(column.id));
      if (unseeded.length) {
        seedResourceImports(this.sheet(), this.state, unseeded);
        unseeded.forEach(column => this.seededResourceImports.add(column.id));
        proposal = preview();
      }
      this.proposal.set(proposal); this.error.set('');
    }
    catch (error) { this.proposal.set(null); this.error.set(error instanceof Error ? error.message : String(error)); }
  }
  disabledSections() {
    const off = this.sections.filter(section => this.state.options[section.key] === false);
    return off.length ? 'Off · ' + off.map(section => section.label).join(', ') : 'All enabled';
  }
  choiceSummary(choice: WizardChoice) {
    return this.selectedAnswers(choice).map(value => {
      const item = choice.candidates.find(c => c.value === value);
      return (item?.label ?? value) + (item?.expertise ? ' ✪ Expertise' : '');
    }).join(', ');
  }
  choiceComplete(choice: WizardChoice) {
    return isCompleteSelection(this.state.answers[choice.id] ?? [], choice.count, choice.candidates.map(candidate => candidate.value));
  }
  choices(choice: WizardChoice) {
    const query = choice.searchable === false ? '' : normalize(this.choiceSearch[choice.id] ?? '');
    const matches = rankSearchResults(choice.candidates.filter(candidate => {
      const selected = this.state.answers[choice.id]?.includes(candidate.value);
      const record = this.records.get(candidate.value);
      return (selected || !record || this.sourceBooks.isVisible(record)) && (selected || normalize(candidate.label).includes(query));
    }), query, candidate => candidate.label);
    return query && choice.featHint ? matches.sort(suggestedFirst) : matches;
  }
  friendlyMessage(message: string) {
    if (message.includes('Missing qualified feature')) return 'A selected class feature is missing from this import. Refresh your content or select another class version.';
    if (message.includes('handler') || message.includes('Unsupported') || message.includes('spell grant')) return 'An option in this content needs manual configuration after the prefill.';
    return message.replace(/\[.*$/, '').replace(/grant/gi, 'option').trim();
  }
  choiceSource(choice: WizardChoice) { return choice.ownerKey ? this.label(choice.ownerKey) : ''; }
  sectionStatus(key: string) {
    return this.state.options[key] === false ? 'Edit Manually' : 'Preserve Manual Edits';
  }
  changeValues(path: string[]) { return this.reviewValues().get(JSON.stringify(path)); }
  hpExplanation(part: WizardHpContribution) {
    const modifier = part.constitutionModifier < 0 ? `− ${Math.abs(part.constitutionModifier)}` : `+ ${part.constitutionModifier}`;
    const counts = new Map<number, number>();
    for (const roll of part.rolls) counts.set(roll, (counts.get(roll) ?? 0) + 1);
    const extra = part.extraHpPerLevel ? ` + ${part.extraHpPerLevel} extra` : '';
    return [...counts].map(([roll, count]) => `${count} × (${roll} ${modifier} CON${extra})`).join(' + ');
  }
  goToStage(stage: number) {
    if (stage < 0 || stage >= this.steps.length || stage > 0 && !this.scoresValid()) return;
    if (this.stage === 0 && stage > 0) this.rebuild();
    if (stage === 2 && !this.canSelect || stage === 3 && !this.canReview) return;
    const needsMatching = stage >= 2 && this.ambiguousCosts().length > 0 && this.costSignature() !== this.reviewedCosts;
    this.stage = needsMatching ? 2 : stage;
    this.costDialog = needsMatching;
    if (!needsMatching) this.focusStage();
  }
  openChoice(choice: WizardChoice) {
    this.goToStage(2);
    this.focusStage(choice.id);
  }
  private focusStage(choiceId?: string) {
    this.focusRequest?.destroy();
    this.focusRequest = afterNextRender(() => {
      const target = choiceId
        ? [...this.host.nativeElement.querySelectorAll<HTMLElement>('[data-choice-id]')].find(element => element.dataset['choiceId'] === choiceId)
        : this.host.nativeElement.querySelector<HTMLElement>('[data-wizard-stage]');
      target?.focus({ preventScroll: true }); target?.scrollIntoView?.({ block: choiceId ? 'center' : 'start' });
    }, { injector: this.injector });
  }
  featOptions(choice: WizardChoice) {
    return [{ value: '', label: 'Choose a feat…' }, ...choice.candidates];
  }
  selectFeat(choice: WizardChoice, value: string) {
    this.state.answers[choice.id] = value ? [value] : [];
    this.rebuild();
  }
  // Expertise candidates can change when a different skill is selected in the same draft.
  selectedAnswers(choice: WizardChoice) {
    const answers = this.state.answers[choice.id] ?? [];
    return choice.scope === 'proficiencies'
      ? answers.filter(value => choice.candidates.some(candidate => candidate.value === value)) : answers;
  }
  toggleChoice(choice: WizardChoice, value: string) {
    const current = this.selectedAnswers(choice);
    this.state.answers[choice.id] = current.includes(value) ? current.filter(entry => entry !== value)
      : choice.count === 1 ? [value] : current.length < choice.count ? [...current, value] : current;
    this.rebuild();
  }
  get canSelect() { return this.scoresValid() && !!this.proposal() && !this.proposal()!.errors.length; }
  get canReview() { return this.canSelect && !this.proposal()!.hpErrors.length && (this.leaveManual || !this.needsManualReview); }
  advance() { if (this.stage !== 0) this.rebuild(); this.goToStage(this.stage + 1); }
  apply(page?: EditorPage) {
    this.rebuild();
    const proposal = this.proposal(); if (this.stage !== 3 || !proposal || !this.canReview) return;
    try { validateBasicInfo(proposal.sheet); this.applied.emit(proposal.sheet); if (page) this.editRequested.emit(page); }
    catch (error) { this.error.set(String(error)); }
  }
}
