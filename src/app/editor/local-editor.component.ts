import { NgTemplateOutlet } from '@angular/common';
import { CreatorOverviewComponent, OverviewView } from './creator-overview.component';
import { creatorPages, CreatorTarget, PAGE_GUIDE } from './creator-overview';
import { InfoButtonComponent } from '../info-button.component';
import { CreatorSections, SectionPage } from './creator-section.component';
import { BastionsEditorComponent } from './bastions-editor.component';
import { BasicInfoEditorComponent } from './basic-info-editor.component';
import { SheetSettingsEditorComponent } from './sheet-settings-editor.component';
import { NotesEditorComponent } from './notes-editor.component';
import { BasicInfoEditorModel } from './basic-info-editor-model';
import { AbilityScoresEditorComponent } from './ability-scores-editor.component';
import { AbilityScoresEditorModel } from './ability-scores-editor-model';
import { ProficienciesEditorComponent } from './proficiencies-editor.component';
import { ProficienciesEditorModel } from './proficiencies-editor-model';
import { CombatEditorComponent } from './combat-editor.component';
import { UiIconComponent } from '../ui-icon.component';
import { characterDescription } from '../character-description';
import { ScrollToTopComponent } from '../scroll-to-top.component';
import { SharedCharacterBannerComponent } from '../characters/shared-character-banner.component';
import { CharacterUpdateNoticeComponent } from '../characters/character-update-notice.component';
import { ThemePickerComponent } from '../theme-picker.component';
import { MobileSheetActionsComponent } from '../sheet/mobile-sheet-actions.component';
import { SwipePagesDirective } from '../sheet/swipe-pages.directive';
import { AppDialogService } from '../services/app-dialog.service';
import { MonstersEditorComponent } from './monsters-editor.component';
import { ItemsEditorComponent } from './items-editor.component';
import { afterNextRender, ChangeDetectorRef, Component, computed, DestroyRef, effect, ElementRef, HostListener, Injector, OnInit, inject, signal, untracked, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ExportedCharacter } from '../models/character.model';
import { CharacterHelpersService } from '../sheet/character-helpers.service';
import { WizardLivePreview } from './wizard-live-preview';
import { canonicalDocument } from '../rules/canonical-document';
import { CharacterRecord } from '../characters/character-repository';
import { CharacterLibraryService } from '../characters/character-library.service';
import { CharacterSharingService } from '../characters/character-sharing.service';
import type { AccessRole, SharedCharacterKey } from '../characters/sync/firebase-character-shares';
import { DEFENSE_ABILITIES, emptyBasicCharacter, validateBasicInfo } from './basic-info';
import { OtherProficienciesComponent } from './other-proficiencies.component';
import { FeaturesEditorComponent } from './features-editor.component';
import { SpellsEditorComponent } from './spells-editor.component';
import { SourceBookFilterComponent } from './source-book-filter.component';
import { forgetEmptyWizardValues } from './wizard-prefill';
import { ClassWizardComponent } from './class-wizard.component';
import { SpeciesEditorComponent } from './species-editor.component';
import { IndexedDbContentCache } from '../content/content-cache';
import { requiresContentReimport } from '../content/content-compatibility';
import { activeContentRevision } from './active-content-revision';
import { refreshCharacterDescriptions } from './refresh-character-content';
import { portableCharacter } from '../characters/portable-character';
import { defaultWalkingSpeed, primaryWalkingSpeed } from '../models/character-speed';
import { TutorialProgressComponent } from '../tutorial/tutorial-progress.component';
import { TutorialService } from '../tutorial/tutorial.service';
import { tutorialSteps } from '../tutorial/tutorial-content';
import { EDITOR_PAGES, EDITOR_ROW_BATCH } from './editor-pages';
import { applyAbilityBonuses } from '../models/ability-score-bonuses';

@Component({
  selector: 'app-local-editor',
  providers: [CreatorSections, WizardLivePreview],
  imports: [NgTemplateOutlet, CreatorOverviewComponent, InfoButtonComponent, TutorialProgressComponent, BastionsEditorComponent, SheetSettingsEditorComponent, NotesEditorComponent, ScrollToTopComponent, SwipePagesDirective, CombatEditorComponent, CharacterUpdateNoticeComponent, SharedCharacterBannerComponent, UiIconComponent, ThemePickerComponent, MobileSheetActionsComponent, FormsModule, RouterLink, BasicInfoEditorComponent, AbilityScoresEditorComponent, ProficienciesEditorComponent, OtherProficienciesComponent, FeaturesEditorComponent, SpellsEditorComponent, SourceBookFilterComponent, ClassWizardComponent, SpeciesEditorComponent, ItemsEditorComponent, MonstersEditorComponent],
  templateUrl: './local-editor.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./editor.css', './creator-register.css'],
})
export class LocalEditorComponent implements OnInit {
  private readonly dialogs = inject(AppDialogService);
  private readonly view = inject(ChangeDetectorRef);
  private readonly library = inject(CharacterLibraryService);
  private readonly injector = inject(Injector);
  private get sharing() { return this.injector.get(CharacterSharingService); }
  sharedCharacter: SharedCharacterKey | null = null;
  readonly sharedRole = signal<AccessRole | null>('edit');
  readonly editingBlocked = computed(() => this.sharedRole() !== 'edit');
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly tutorial = this.route.snapshot.data['tutorial'] ? this.injector.get(TutorialService) : null;
  private readonly destroyRef = inject(DestroyRef);
  private readonly helpers = inject(CharacterHelpersService);
  // Models live with the shell so unfinished inputs survive page switches.
  private readonly formContext = {
    sheet: () => this.sheet,
    changed: () => this.changed(),
    reportError: (message: string) => this.error.set(message),
  };
  readonly basicInfo = new BasicInfoEditorModel(this.formContext, this.helpers, this.dialogs);
  readonly abilities = new AbilityScoresEditorModel(this.formContext, this.helpers);
  readonly proficiencies = new ProficienciesEditorModel(this.formContext, this.helpers);
  readonly busy = signal(false);
  readonly tutorialMoving = signal(false);
  readonly refreshingDescriptions = signal(false);
  readonly descriptionRefreshSkipped = signal<{ name: string; reason: string }[]>([]);
  readonly message = signal('');
  readonly error = signal('');
  readonly pages: readonly string[] = EDITOR_PAGES;
  get hasCastingSources() { return this.character.featureSources?.some(source => source.isSpellcastingSource && source.name?.trim()) ?? false; }
  get hasSpellSlots() { return Object.values(this.character.spellSlots ?? {}).some(slots => slots.length > 0); }
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  readonly sections = inject(CreatorSections);
  readonly sectionPages: readonly SectionPage[] = ['basic', 'proficiencies', 'sources'];
  // Editor models mutate the draft in place. Refresh totals on edits and replacements only.
  private readonly draftRevision = signal(0);
  readonly register = computed(() => {
    this.draftRevision();
    return creatorPages(this.sheet, this.helpers);
  });
  selectRegisterPage(index: number) {
    if (this.busy()) return;
    this.setPage(index);
    const form = this.host.nativeElement.querySelector<HTMLElement>('#basic-info');
    if (form && form.getBoundingClientRect().top < 0) form.scrollIntoView?.({ block: 'start' });
  }
  overview: OverviewView | null = null;
  get guide() { return PAGE_GUIDE[EDITOR_PAGES[this.page]]; }
  jumpTo(target: CreatorTarget) {
    this.overview = null;
    if (this.busy()) return;
    if (target.wizard && !this.editingBlocked()) { this.wizardOpen = true; return; }
    this.setPage(this.pages.indexOf(target.page));
    const area = this.sectionPages[this.page];
    if (target.section && area && !this.sections.isOpen(area, target.section)) {
      this.sections.toggle(area, target.section);
    }
    afterNextRender(() => {
      const root = this.host.nativeElement;
      const field = target.field && root.querySelector<HTMLElement>(
        target.field === 'maxHp' ? '#maxHp' : '#basic-info input[name="name"]'
      );
      const heading = target.section && root.querySelector<HTMLElement>('[data-section="' + target.section + '"] h2 button');
      const destination = field || heading || root.querySelector<HTMLElement>('#basic-info');
      destination?.focus({ preventScroll: true });
      destination?.scrollIntoView?.({ block: field || heading ? 'center' : 'start' });
    }, { injector: this.injector });
  }
  page = 0;
  readonly pageLoading = signal(false);
  private pageFrame?: number;

  private cancelPageLoad() {
    if (this.pageFrame !== undefined) cancelAnimationFrame(this.pageFrame);
    this.pageFrame = undefined;
    this.pageLoading.set(false);
  }

  private showPage(page: number) {
    this.cancelPageLoad();
    this.page = page;
    const total = this.register().flatMap(group => group.rows).find(row => row.index === page)?.total;
    if (typeof total !== 'number' || total <= EDITOR_ROW_BATCH) return;

    // Paint the destination and its status before Angular constructs the heavier controls.
    this.pageLoading.set(true);
    this.pageFrame = requestAnimationFrame(() => {
      this.pageFrame = requestAnimationFrame(() => {
        this.pageFrame = undefined;
        this.pageLoading.set(false);
      });
    });
  }

  sheet = emptyBasicCharacter();
  version = 0;
  // Navigation info is transient, so reloading the editor won't reopen the wizard.
  wizardOpen = this.router.currentNavigation()?.extras.info === 'guided-setup';
  readonly wizardAppliedMessage = 'Wizard prefill applied. Save when ready.';
  private readonly liveWizard = inject(WizardLivePreview);
  private undoDraft?: ExportedCharacter;
  undoWizard() {
    if (!this.undoDraft || this.busy() || this.editingBlocked()) return;
    this.sheet = this.undoDraft;
    this.changed();
    this.message.set('Wizard changes undone.');
  }
  applyWizard(sheet: ExportedCharacter) {
    if (this.editingBlocked()) return;
    const before = structuredClone(this.sheet);
    this.sheet = sheet; this.wizardOpen = false; this.changed();
    this.undoDraft = before;
    this.message.set(this.wizardAppliedMessage);
  }
  protected readonly savedState = signal(canonicalDocument(this.sheet));
  // Cache only the display. Navigation and unload guards always inspect the live draft.
  protected readonly draftDirty = computed(() => {
    this.draftRevision();
    return this.unsaved;
  });

  get character() { return this.sheet.character!; }
  setPage(page: number) {
    if (this.busy() || page < 0 || page >= this.pages.length) return;
    if (page !== this.page) this.showPage(page);
    this.view.markForCheck();
    if (!this.undoDraft) this.message.set('');
    this.error.set('');
  }
  private normalizeAbilities() {
    this.character.abilityScores ??= {};
    for (const ability of DEFENSE_ABILITIES) this.character.abilityScores[ability.key] ??= 10;
  }
  get unsaved() { return canonicalDocument(this.sheet) !== this.savedState(); }

  constructor() {
    this.destroyRef.onDestroy(() => this.cancelPageLoad());
    if (this.tutorial) {
      effect(() => {
        const step = tutorialSteps[this.tutorial!.step()];
        if (step.page) untracked(() => {
          this.setPage(this.pages.indexOf(step.page!));
          if (step.id === 'scores') this.sections.show('basic', 'scores');
          if (step.id === 'background-bonus') this.sections.show('basic', 'bonuses', 'background');
          if (step.id === 'inspect-resource') {
            this.sections.show('sources', 'tutorial-signal');
            this.sections.sourceTabs.set('tutorial-signal', 'Resources');
          }
        });
      });
    }
  }

  ngOnInit() {
    this.route.data.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(data => {
      const ownerUid = this.route.snapshot.paramMap.get('owner');
      const characterId = this.route.snapshot.paramMap.get('id');
      this.sharedRole.set('edit');
      this.sharedCharacter = ownerUid && characterId ? { ownerUid, characterId } : null;
      if (this.tutorial) {
        const sheet = this.tutorial.practiceSheet();
        this.open({ id: sheet.character!.characterUuid!, sheet, version: 0, updatedAt: new Date().toISOString() }, true);
      } else if (data['editorCharacter']) this.open(data['editorCharacter'], true);
    });
  }

  changed() { this.undoDraft = undefined; this.liveWizard.invalidate(); forgetEmptyWizardValues(this.sheet); this.draftRevision.update(n => n + 1); applyAbilityBonuses(this.sheet); this.character.description = characterDescription(this.sheet, true); this.view.markForCheck(); this.message.set(''); this.error.set(''); }
  canLeave() { return !this.unsaved || this.dialogs.confirm('You have unsaved changes. Leave without saving?', 'Unsaved Changes', 'Leave Without Saving'); }
  updateSharedAccess(role: AccessRole | null) {
    this.sharedRole.set(role);
    if (this.editingBlocked()) this.wizardOpen = false;
  }

  readonly reloading = signal(false);
  async refreshCharacter() {
    if (this.busy() || this.reloading()) return;
    try {
      const key = this.sharedCharacter;
      if (key) {
        if (this.sharedRole() === null) {
          await this.router.navigateByUrl('/');
          return;
        }
        if (this.sharedRole() === 'view') {
          await this.router.navigate(['/shared-characters', key.ownerUid, key.characterId]);
          return;
        }
      }
      if (this.unsaved && !await this.dialogs.confirm('Reloading will discard your unsaved changes.', 'Reload character?', 'Reload')) return;
      this.reloading.set(true);
      if (key) {
        const { record, access } = await this.sharing.open(key);
        this.updateSharedAccess(access.role);
        if (access.role === 'edit') this.open(record, true);
        return;
      }
      const record = await this.library.get(this.character.characterUuid!);
      if (!record) { await this.router.navigateByUrl('/'); return; }
      this.open(record, true);
    } catch (error) { this.error.set(String(error)); }
    finally { this.reloading.set(false); }
  }
  @HostListener('window:beforeunload', ['$event']) beforeUnload(event: BeforeUnloadEvent) {
    if (this.unsaved) event.preventDefault();
  }

  newCharacter() {
    if (this.busy()) return;
    if (!this.canLeave()) return;
    this.sheet = emptyBasicCharacter(); this.version = 0;
    this.view.markForCheck();
    this.savedState.set(canonicalDocument(this.sheet));
    this.resetInputs();
  }

  open(entry: CharacterRecord, routeApproved = false) {
    if (this.busy()) return;
    if (!routeApproved && !this.canLeave()) return;
    this.sheet = portableCharacter(entry.sheet);
    this.character.level ??= 1; this.character.maxHp ??= 0; this.character.armorClass ??= 10;
    this.character.resistances ??= []; this.character.senses ??= {}; this.character.speeds ??= [];
    if (!primaryWalkingSpeed(this.character.speeds)) this.character.speeds.unshift(defaultWalkingSpeed(this.character.speeds));
    this.normalizeAbilities();
    this.version = entry.version;
    this.view.markForCheck();
    this.savedState.set(canonicalDocument(this.sheet));
    this.resetInputs();
    this.message.set('Character loaded.');
  }

  private resetInputs() {
    this.undoDraft = undefined; this.liveWizard.invalidate();
    this.draftRevision.update(n => n + 1);
    this.cancelPageLoad();
    this.page = 0;
    this.sections.reset();
    this.proficiencies.trainedOnly = false;
    this.basicInfo.resetInputs();
    this.error.set(''); this.message.set('');
    this.descriptionRefreshSkipped.set([]);
  }

  async refreshDescriptions() {
    if (this.busy() || this.editingBlocked()) return;
    this.busy.set(true); this.refreshingDescriptions.set(true);
    this.error.set(''); this.message.set('Refreshing descriptions from the installed library…');
    this.descriptionRefreshSkipped.set([]);
    const draft = this.sheet;
    try {
      const before = canonicalDocument(draft);
      const cache = new IndexedDbContentCache();
      const revision = await activeContentRevision(cache);
      if (!revision) throw new Error('Import a content library before refreshing descriptions.');
      if (requiresContentReimport(revision)) throw new Error('Reimport the content library before refreshing descriptions.');
      const result = await refreshCharacterDescriptions(draft, cache, revision);
      if (this.destroyRef.destroyed) return;
      if ((await activeContentRevision(cache))?.id !== revision.id) throw new Error('The content library changed during refresh. Try again.');
      if (this.sheet !== draft || canonicalDocument(this.sheet) !== before) throw new Error('The character changed during refresh. Try again.');
      this.sheet = result.sheet;
      this.changed();
      this.descriptionRefreshSkipped.set(result.skipped);
      this.message.set(`Refreshed ${result.refreshed} entries. ${result.skipped.length} skipped. Review the details and save your character to keep the updates.`);
    } catch (error) {
      this.message.set('');
      this.error.set(error instanceof Error ? error.message : String(error));
    } finally { this.refreshingDescriptions.set(false); this.busy.set(false); this.view.markForCheck(); }
  }

  async save() {
    if (this.busy() || this.editingBlocked()) return;
    this.busy.set(true); this.error.set('');
    try {
      applyAbilityBonuses(this.sheet);
      this.character.description = characterDescription(this.sheet, true);
      validateBasicInfo(this.sheet);
      if (this.character.calculateAC) this.character.armorClass = this.basicInfo.calculatedAc.ac;
      const snapshot = structuredClone(this.sheet);
      const key = this.sharedCharacter;
      if (this.tutorial) this.tutorial.save(snapshot);
      else this.version = key ? await this.sharing.save(key, snapshot, this.version) : await this.library.save(snapshot, this.version);
      this.view.markForCheck();
      this.undoDraft = undefined;
      this.savedState.set(canonicalDocument(snapshot));
      this.message.set(this.tutorial ? 'Practice progress saved.' : key ? 'Shared character saved.' : 'Character saved on this device.');
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : String(error));
      const area = this.sectionPages[this.page];
      const invalid = this.host.nativeElement.querySelector<HTMLElement>('#basic-info :is(input, select, textarea).ng-invalid');
      const section = invalid?.closest<HTMLElement>('[data-section]')?.dataset['section'];
      if (area && section && invalid) {
        this.sections.show(area, section);
        requestAnimationFrame(() => {
          invalid.focus({ preventScroll: true });
          invalid.scrollIntoView({ block: 'center' });
        });
      }
    }
    finally {
      // Saving can normalize draft values even when validation or persistence fails.
      this.draftRevision.update(n => n + 1);
      this.busy.set(false);
    }
  }

  async moveTutorial(step: number | null) {
    if (!this.tutorial || this.tutorialMoving() || this.busy()) return;
    this.tutorialMoving.set(true);
    try {
      if (this.unsaved) await this.save();
      else this.error.set('');
      if (!this.error() && await this.tutorial.navigate(step)) {
        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'instant' });
      }
    } catch (error) {
      this.error.set(String(error));
    } finally { this.tutorialMoving.set(false); }
  }

  async viewSheet() {
    if (this.busy() || this.editingBlocked()) return;
    await this.save();
    const key = this.sharedCharacter;
    if (this.error()) return;
    if (this.tutorial) { await this.router.navigateByUrl('/tutorial/sheet'); return; }
    if (this.version > 0) await this.router.navigate(key
      ? ['/shared-characters', key.ownerUid, key.characterId] : ['/characters', this.character.characterUuid]);
  }

}
