import { ActiveSheetPageDirective } from './active-sheet-page.directive';
import { BastionsPageComponent } from './bastions-page.component';
import { SHEET_PAGES, isSheetPageVisible, sheetPageForAnchor } from '../models/sheet-pages';
import { SheetLayoutService, SHEET_BREAKPOINTS, sheetColumnCapacity } from './sheet-layout.service';
import { MobileCharacterHeaderComponent } from './mobile-character-header.component';
import { MobileCombatPageComponent } from './mobile-combat-page.component';
import { MobileSheetStatusComponent } from './mobile-sheet-status.component';
import { SheetHealthBarComponent } from './sheet-health-bar.component';
import { MobileCharacterInfoPageComponent } from './mobile-character-info-page.component';
import { MobileSheetActionsComponent } from './mobile-sheet-actions.component';
import { SwipePagesDirective } from './swipe-pages.directive';
import { UiIconComponent } from '../ui-icon.component';
import { ScrollToTopComponent } from '../scroll-to-top.component';
import type { AccessRole } from '../characters/sync/firebase-character-shares';
import { TutorialService } from '../tutorial/tutorial.service';
import { TutorialProgressComponent } from '../tutorial/tutorial-progress.component';
import { tutorialSteps } from '../tutorial/tutorial-content';
import { SharedCharacterBannerComponent } from '../characters/shared-character-banner.component';
import { CharacterUpdateNoticeComponent } from '../characters/character-update-notice.component';
import { CharacterSessionService } from '../characters/character-session.service';
import { ThemePickerComponent } from '../theme-picker.component';
import { ScrollableTabsDirective } from '../scrollable-tabs.directive';
import { AppDialogService } from '../services/app-dialog.service';
import { observeResizeAfterFrame } from '../resize-observer';
import { Component, inject, signal, ElementRef, viewChild, OnDestroy, computed, effect, untracked, afterNextRender, afterRenderEffect, DestroyRef, NgZone, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { ActivatedRoute, RouterModule, Router } from '@angular/router';
import { CharacterLibraryService } from '../characters/character-library.service';
import { CharacterStore } from '../stores/character.store';
import { previewDawn } from '../services/dawn-recovery';
import { RestService } from '../services/rest.service';
import { UnsavedChangesGuard } from '../guards/unsaved-changes.guard';
import { CharacterInfoPageComponent } from './character-info-page.component';
import { FeaturesPageComponent } from './features-page.component';
import { SpellsPageComponent } from './spells-page.component';
import { EquipmentPageComponent } from './equipment-page.component';
import { MonstersPageComponent } from './monsters-page.component';
import { NotesPageComponent } from './notes-page.component';

@Component({
  selector: 'app-character-sheet',
  host: { '(window:beforeunload)': 'beforeUnload($event)', class: 'block w-full min-w-0 max-w-full', '[attr.data-sheet-mode]': 'layout.mode()', '[class.short-tablet]': 'layout.shortTablet()', '[style.--sheet-status-scroll.px]': 'phoneStatusScroll()' },
  imports: [TutorialProgressComponent, BastionsPageComponent, ScrollToTopComponent, MobileCharacterHeaderComponent, MobileCombatPageComponent, MobileCharacterInfoPageComponent, MobileSheetStatusComponent, MobileSheetActionsComponent, SwipePagesDirective, CharacterUpdateNoticeComponent, SharedCharacterBannerComponent, UiIconComponent,
    ThemePickerComponent, SheetHealthBarComponent,
    ActiveSheetPageDirective,
    ScrollableTabsDirective,
    CommonModule,
    RouterModule,
    CharacterInfoPageComponent,
    FeaturesPageComponent,
    SpellsPageComponent,
    EquipmentPageComponent,
    MonstersPageComponent,
    NotesPageComponent,
  ],
  styleUrl: './character-sheet-layout.css',
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <main [inert]="reloading()" class="sheet-main max-w-[1200px] mx-auto my-2 sm:my-6 px-2 py-2 sm:p-4">
      @if (characterData()) {
        @if (tutorial) { <app-tutorial-progress class="mb-3 block" [busy]="isSaving() || tutorialMoving()" (move)="moveTutorial($event)" /> }
        <div #sheetChrome class="sheet-chrome bg-surface">
        <div #sheetIdentity class="sheet-identity bg-surface">
        <header class="flex items-center gap-2 min-w-0 mb-2 sm:mb-3">
          <a [routerLink]="tutorial ? '/tutorial' : '/'" [attr.aria-label]="tutorial ? 'Back to Tutorial' : 'Back to characters'"
            class="min-h-10 min-w-10 inline-flex items-center justify-center shrink-0 rounded-lg bg-surface-container text-on-surface hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary">
            <app-ui-icon name="left" />
          </a>
          <div class="desktop-title hidden min-w-0 sm:block">
            <h1 class="break-words text-2xl font-bold">Character Sheet</h1>
            <p class="hidden sm:block text-xs text-on-surface-variant break-words">{{ characterData()?.character?.name || 'Unnamed Character' }}</p>
          </div>
          <div class="flex min-w-0 flex-1 items-center">
            <app-mobile-character-header class="min-w-0" [characterData]="characterData()" />
            @if (layout.mode() === 'phone') {
              <div class="compact-health-slot" [class.invisible]="!compactHealthVisible()"
                [attr.aria-hidden]="!compactHealthVisible() ? 'true' : null">
                <div class="compact-health rounded-full bg-surface-container-high px-2 py-1" role="img"
                  [attr.aria-label]="(characterData()?.character?.currentHp ?? 0) + ' of ' + mobileStatus.maxHp() + ' HP, ' + mobileStatus.temporaryHp() + ' temporary HP'">
                  <app-sheet-health-bar class="h-1!" aria-hidden="true" [health]="mobileStatus.healthPercent()" [temporaryHealth]="mobileStatus.temporaryHealthPercent()" />
                </div>
              </div>
            }
          </div>
          <app-mobile-sheet-actions [expanded]="compact()" [themeOnly]="true" />
        </header>
        </div>

        <div #sheetStatus class="sheet-status bg-surface"
          [style.clip-path]="phoneStatusScroll() ? 'inset(var(--sheet-status-offset) 0 0)' : null"
          (focusin)="revealPhoneStatus()">
        @let dirty = hasUnsavedChanges();
        @if (sharedCharacter(); as shared) {
          <app-shared-character-banner class="mb-2 block" [character]="shared" [loadedVersion]="session.loadedVersion()"
            [dirty]="viewOnly() ? hasReloadChanges() : dirty" [editAccessRemoved]="shared.role === 'edit' && viewOnly()"
            [viewOnly]="viewOnly()" [accessRevoked]="sharedAccessRevoked()" [busy]="isSaving()"
            (accessChanged)="updateSharedAccess(shared, $event)" (refresh)="refreshCharacter()" />
        } @else {
        <app-character-update-notice [dirty]="dirty" [characterId]="store.nativeCharacterId()" [characterName]="characterData()?.character?.name || 'Unnamed Character'" [loadedVersion]="session.loadedVersion()" [busy]="isSaving()" (refresh)="refreshCharacter()" />
        }

        <!-- Desktop action bar -->
        <div class="desktop-actions hidden sm:flex sm:flex-wrap items-center gap-2 mb-4">
          <div class="flex items-center gap-1.5 min-w-0 sm:mr-auto">
            @if (!viewOnly()) {
            <button type="button" (click)="quickSave()" [disabled]="isSaving()"
              class="min-h-10 flex-1 sm:flex-none whitespace-nowrap rounded-lg bg-secondary-container text-on-secondary-container px-3 py-2 text-sm font-semibold disabled:opacity-50">
              <span aria-hidden="true" class="inline-block mr-1" [class.animate-spin]="isSaving()"><app-ui-icon [name]="isSaving() ? 'loader' : 'save'" /></span>
              {{ isSaving() ? 'Saving…' : dirty ? 'Save changes' : 'Saved' }}
            </button>
            }
          </div>
          <app-theme-picker class="min-w-0 sm:order-last sm:w-44" />
          <div class="col-span-2 flex gap-2 sm:col-span-1">
            @if (creatorAvailable && !viewOnly()) {
              <button type="button" (click)="editCharacter()" [disabled]="isSaving() || isOpeningEditor()" [attr.aria-busy]="isOpeningEditor()"
                class="min-h-10 flex-1 sm:flex-none rounded-lg bg-primary-container text-on-primary-container px-3 py-2 text-sm font-semibold hover:brightness-110 disabled:opacity-50"
                title="Save Changes and Open the Character Editor">
                <span aria-hidden="true" class="inline-block" [class.animate-spin]="isOpeningEditor()"><app-ui-icon [name]="isOpeningEditor() ? 'loader' : 'edit'" /></span> {{ isOpeningEditor() ? 'Opening…' : 'Edit' }}
              </button>
            }
            <button
              (click)="performShortRest()"
              class="min-h-10 flex-1 sm:flex-none px-3 py-2 bg-blue-container text-on-blue-container font-medium rounded-lg hover:brightness-110 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:brightness-95 transition-all text-sm"
              title="Rest for 1 hour - restores SHORT_REST resources"
            >
              <app-ui-icon name="campfire" /> Short Rest
            </button>
            <button
              (click)="performLongRest()"
              class="min-h-10 flex-1 sm:flex-none px-3 py-2 bg-purple-container text-on-purple-container font-medium rounded-lg hover:brightness-110 hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary active:brightness-95 transition-all text-sm"
              title="Rest for 8 hours - restores LONG_REST resources and heals to full"
            >
              <app-ui-icon name="rest" /> Long Rest
            </button>
          </div>
        </div>

        <ng-template #restReport>
        @if (restService.report(); as report) {
          <section class="mb-2 rounded-xl border border-outline-variant bg-surface-container text-on-surface sm:mb-4" aria-label="Rest summary" role="status" aria-live="polite">
            <div class="flex items-center justify-between gap-2 px-3 py-1.5">
              <h2 class="flex min-w-0 items-center gap-2 text-sm font-semibold">
                <app-ui-icon [name]="report.icon" class="text-lg text-primary" /> {{ report.title }}
              </h2>
              <button type="button" class="inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-primary px-3 text-sm font-semibold text-on-primary hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                aria-label="Dismiss rest report" (click)="restService.report.set(null)">
                <app-ui-icon name="close" /> Dismiss
              </button>
            </div>
            @if (report.groups.length) {
              <div class="max-h-48 overflow-y-auto overscroll-contain divide-y divide-outline-variant border-t border-outline-variant px-3" tabindex="0" role="region" aria-label="Rest changes">
                @for (group of report.groups; track group) {
                  <div class="py-2 text-sm [overflow-wrap:anywhere]">
                    @if (group.name) { <h3 class="mb-1 font-semibold">{{ group.name }}</h3> }
                    <dl class="space-y-1">
                      @for (row of group.rows; track row) {
                        <div class="flex items-center justify-between gap-3">
                          <dt class="min-w-0 text-on-surface-variant">{{ row.label }}</dt>
                          <dd class="min-w-10 shrink-0 rounded-md px-2 py-0.5 text-center text-xs font-semibold tabular-nums"
                            [class]="row.delta > 0 ? 'bg-green-container text-on-green-container' : 'bg-surface-container-highest text-on-surface'">
                            {{ row.delta > 0 ? '+' : '' }}{{ row.delta }}
                          </dd>
                        </div>
                      }
                    </dl>
                  </div>
                }
              </div>
            } @else { <p class="px-3 pb-3 text-sm text-on-surface-variant">No resources needed restoring.</p> }
          </section>
        }
        </ng-template>


        <app-mobile-sheet-status #mobileStatus [viewOnly]="viewOnly()" [tablet]="layout.mode() === 'tablet'" [desktop]="!compact()" [sheet]="characterData()!" [openingEditor]="isOpeningEditor()" (edit)="editCharacter()" [saving]="isSaving()" [dirty]="dirty" (save)="quickSave()" (shortRest)="performShortRest()" (longRest)="performLongRest()" />
        <ng-container [ngTemplateOutlet]="restReport" />
        </div>
        </div>
        <div #tabsOrigin></div>
        <div #pageNavigation class="sheet-tabs bg-surface pt-2 sm:pt-0">
          <nav [appScrollableTabs]="currentPage()" [sheetTabs]="true" class="justify-between mb-3 sm:mb-6 items-stretch" aria-label="Character sheet pages">
            @for (page of pages(); track page.id) {
              <button type="button" (click)="switchPage(page.id)" [attr.aria-current]="currentPage() === page.id ? 'page' : null"
                class="px-6 py-3 font-semibold transition-colors flex-auto border-b-4"
                [class.border-transparent]="currentPage() !== page.id" [class.border-primary]="currentPage() === page.id" [class.text-primary]="currentPage() === page.id" [class.text-on-surface-variant]="currentPage() !== page.id">
                {{ page.label }}
              </button>
            }
          </nav>
        </div>
        <div #tabContent tabindex="-1" role="region" aria-label="Current character sheet tab" appSwipePages [swipeNavigation]="pageNavigation" [swipeMaxWidth]="breakpoints.desktop" [swipePrevious]="currentPage() !== pages()[0].id" [swipeNext]="currentPage() !== pages()[pages().length - 1].id" (pageSwipe)="swipePage($event)" class="sheet-tab-content min-w-0">
          <app-scroll-to-top [target]="tabContent" [navigation]="pageNavigation" [page]="currentPage()"
            [returningInset]="layout.mode() === 'phone' ? phoneStatusScroll() : 0" />
          @let showCompactOverview = currentPage() === 1 && !overviewDesktop();
          <div [class.hidden]="!showCompactOverview">
            <app-mobile-character-info-page *appActiveSheetPage="showCompactOverview" [wideLayout]="layout.wideTablet() && layout.contentColumns() >= 2" [characterData]="characterData()" (navigateToFeatures)="navigateToFeatures($event)" (inspirationChanged)="onInspirationChanged($event)" (characterRested)="onCharacterRested($event)" />
          </div>
          @let showDesktopOverview = currentPage() === 1 && overviewDesktop();
          <div [class.hidden]="!showDesktopOverview">
            <app-character-info-page *appActiveSheetPage="showDesktopOverview" [characterData]="characterData()" (navigateToFeatures)="navigateToFeatures($event)" (inspirationChanged)="onInspirationChanged($event)" (characterRested)="onCharacterRested($event)" />
          </div>
          @if (isPageVisible(7)) {
            @let showCombat = currentPage() === 7;
            <div [class.hidden]="!showCombat">
              <app-mobile-combat-page *appActiveSheetPage="showCombat" [characterData]="characterData()" (navigateToFeatures)="navigateToFeatures($event)" />
            </div>
          }
          @let showFeatures = currentPage() === 2;
          <div [class.hidden]="!showFeatures">
            <app-features-page *appActiveSheetPage="showFeatures" [characterData]="characterData()" />
          </div>
          @if (isPageVisible(3)) {
            @let showSpells = currentPage() === 3;
            <div [class.hidden]="!showSpells">
              <app-spells-page *appActiveSheetPage="showSpells" [characterData]="characterData()" (navigateToSource)="navigateToFeatures($event)" />
            </div>
          }
          @if (isPageVisible(4)) {
            @let showEquipment = currentPage() === 4;
            <div [class.hidden]="!showEquipment">
              <app-equipment-page *appActiveSheetPage="showEquipment" (navigateToSource)="navigateToFeatures($event)" [characterData]="characterData()" />
            </div>
          }
          @if (isPageVisible(5)) {
            @let showCompanions = currentPage() === 5;
            <div [class.hidden]="!showCompanions">
              <app-monsters-page *appActiveSheetPage="showCompanions" [characterData]="characterData()" />
            </div>
          }
          @if (isPageVisible(8)) {
            @let showBastions = currentPage() === 8;
            <div [class.hidden]="!showBastions">
              <app-bastions-page *appActiveSheetPage="showBastions" [characterData]="characterData()" />
            </div>
          }
          @if (isPageVisible(6)) {
            @let showNotes = currentPage() === 6;
            <div [class.hidden]="!showNotes">
              <app-notes-page *appActiveSheetPage="showNotes" [characterData]="characterData()" />
            </div>
          }
        </div>
      } @else {
        <p>
          No character loaded. Use the
          <a [routerLink]="['/']" class="text-primary underline">import page</a>.
        </p>
      }

    </main>
  `,
})
export class CharacterSheetComponent implements OnDestroy {
  readonly layout = inject(SheetLayoutService);
  readonly breakpoints = SHEET_BREAKPOINTS;
  readonly compact = this.layout.compact;
  readonly overviewDesktop = signal(false);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly content = viewChild<ElementRef<HTMLElement>>('tabContent');
  private readonly chrome = viewChild<ElementRef<HTMLElement>>('sheetChrome');
  private readonly destroyRef = inject(DestroyRef);
  private syncOverview() {
    const desktop = !this.compact();
    // Keep an overview's modal and its Angular view alive until the user closes it.
    if (desktop !== this.overviewDesktop() && this.element.nativeElement.querySelector('dialog[open], [aria-modal="true"]')) return;
    this.overviewDesktop.set(desktop);
  }
  private readonly dialogs = inject(AppDialogService);
  protected store = inject(CharacterStore);
  readonly session = inject(CharacterSessionService);
  readonly reloading = signal(false);
  hasReloadChanges() { return this.unsavedChangesGuard.hasUnsavedChanges(this.characterData(), true); }
  async refreshCharacter() {
    if (this.isSaving() || this.reloading()) return;
    if (this.sharedAccessRevoked()) {
      await this.router.navigateByUrl('/');
      return;
    }
    const id = this.store.nativeCharacterId();
    const shared = this.sharedCharacter();
    if (!id) return;
    if (this.hasReloadChanges() && !await this.dialogs.confirm(
      this.viewOnly() ? 'Reloading will discard your temporary changes.' : 'Reloading will discard your unsaved changes.',
      'Reload character?', 'Reload')) return;
    this.reloading.set(true);
    try {
      if (shared) await this.session.openShared(shared);
      else await this.session.open(id);
    } catch (error) { await this.dialogs.alert(String(error)); }
    finally { this.reloading.set(false); }
  }
  private library = inject(CharacterLibraryService);
  private router = inject(Router);
  readonly tutorial = inject(ActivatedRoute).snapshot.data['tutorial'] ? inject(TutorialService) : null;
  readonly creatorAvailable = true;
  private fallbackVersion?: Promise<number>;
  protected restService = inject(RestService);
  private unsavedChangesGuard = inject(UnsavedChangesGuard);

  characterData = this.store.characterData;
  readonly sharedCharacter = this.store.sharedCharacter;
  private readonly checkedSharedAccess = signal<{ shared: NonNullable<ReturnType<CharacterStore['sharedCharacter']>>; role: AccessRole | null } | null>(null);
  private readonly sharedRole = computed(() => {
    const shared = this.sharedCharacter();
    const checked = this.checkedSharedAccess();
    return checked && checked.shared === shared ? checked.role : shared?.role;
  });
  readonly sharedAccessRevoked = computed(() => this.sharedRole() === null);
  readonly viewOnly = computed(() => this.sharedRole() === 'view' || this.sharedAccessRevoked());

  updateSharedAccess(shared: NonNullable<ReturnType<CharacterStore['sharedCharacter']>>, role: AccessRole | null) {
    if (this.sharedCharacter() !== shared) return;
    if (role === 'edit' && !this.store.nativeSave) this.session.enableSharedSave();
    this.checkedSharedAccess.set({ shared, role });
  }
  currentPage = signal(1);
  readonly pages = computed(() => SHEET_PAGES.filter(page => this.isPageVisible(page.id)));
  isPageVisible(id: number) { return isSheetPageVisible(this.characterData(), id); }
  swipePage(direction: number) {
    const index = this.pages().findIndex(page => page.id === this.currentPage());
    const target = this.pages()[index + direction];
    if (target) this.switchPage(target.id);
  }
  private readonly tabs = viewChild<ElementRef<HTMLElement>>('pageNavigation');
  private readonly tabsOrigin = viewChild<ElementRef<HTMLElement>>('tabsOrigin');
  private readonly identity = viewChild<ElementRef<HTMLElement>>('sheetIdentity');
  private readonly status = viewChild<ElementRef<HTMLElement>>('sheetStatus');
  protected readonly phoneStatusScroll = signal(0);
  private readonly phoneStatusHeight = signal(0);
  protected readonly compactHealthVisible = computed(() => this.layout.mode() === 'phone'
    && this.phoneStatusHeight() > 0 && this.phoneStatusScroll() >= this.phoneStatusHeight());
  private lastHeaderScroll = 0;
  private headerFrame = 0;
  private readonly zone = inject(NgZone);
  private readonly schedulePhoneHeader = () => {
    if (this.layout.mode() !== 'phone' || this.headerFrame) return;
    this.headerFrame = window.requestAnimationFrame(() => {
      this.headerFrame = 0;
      this.updatePhoneHeader();
    });
  };
  private previousMode = this.layout.mode();
  private readonly pageScroll = new Map<string, number>();
  private readonly viewportScroll = new Map<string, number>();
  private scrollKey(page: number) { return `${this.layout.mode()}:${page}`; }
  private scrollFrame = 0;
  private headerScrollRange() {
    const origin = this.tabsOrigin()?.nativeElement;
    const tabs = this.tabs()?.nativeElement;
    if (!origin || !tabs) return 0;
    const identity = this.layout.mode() === 'phone' ? this.identity()?.nativeElement : undefined;
    const inset = identity
      ? (Number.parseFloat(window.getComputedStyle(identity).top) || 0) + identity.offsetHeight
      : Number.parseFloat(window.getComputedStyle(tabs).top) || 0;
    return Math.max(0, origin.getBoundingClientRect().top + window.scrollY - inset);
  }
  private updatePhoneHeader() {
    if (this.layout.mode() !== 'phone') return;
    const status = this.status()?.nativeElement;
    if (!status) return;
    const top = Math.max(0, window.scrollY);
    const delta = top - this.lastHeaderScroll;
    this.lastHeaderScroll = top;
    if (!delta) return;
    const hidden = this.phoneStatusScroll();
    const measuredHeight = this.phoneStatusHeight();
    if ((delta < 0 && hidden === 0) || (delta > 0 && measuredHeight > 0 && hidden === measuredHeight)) return;
    if (status.querySelector(':focus-visible, dialog[open], [aria-modal="true"]')) return;
    const height = measuredHeight || status.offsetHeight;
    // Hide only the portion that has passed the pinned identity in normal document flow.
    const maxHidden = Math.min(height, Math.max(0, top - this.headerScrollRange() + height));
    const next = Math.min(maxHidden, Math.max(0, hidden + delta));
    if (next !== hidden) this.zone.run(() => this.phoneStatusScroll.set(next));
  }
  protected revealPhoneStatus() { this.phoneStatusScroll.set(0); }
  hasUnsavedChanges() { return this.unsavedChangesGuard.hasUnsavedChanges(this.characterData()); }
  switchPage(page: number, restoreScroll = true) {
    if (!this.pages().some(entry => entry.id === page) || page === this.currentPage()) return;
    let headerScroll = 0, headerPinned = false;
    if (typeof window !== 'undefined') {
      if (this.compact()) {
        const range = this.headerScrollRange();
        headerScroll = Math.min(window.scrollY, range);
        headerPinned = window.scrollY >= range - 1;
        this.pageScroll.set(this.scrollKey(this.currentPage()), Math.max(0, window.scrollY - range));
      }
      cancelAnimationFrame(this.scrollFrame);
    }
    this.currentPage.set(page);
    if (restoreScroll && typeof window !== 'undefined') {
      this.scrollFrame = requestAnimationFrame(() => {
        // The header belongs to the sheet, never to an individual tab. While it is still
        // exposed, keep its current position instead of collapsing it for a cached tab offset.
        const range = this.headerScrollRange();
        const top = !this.compact() ? 0 : headerPinned
          ? range + (this.pageScroll.get(this.scrollKey(page)) ?? 0)
          : Math.min(headerScroll, range);
        window.scrollTo({ top, behavior: 'instant' });
        this.lastHeaderScroll = Math.max(0, window.scrollY);
      });
    }
  }
  beforeUnload(event: BeforeUnloadEvent) {
    if (this.hasUnsavedChanges()) event.preventDefault();
  }
  ngOnDestroy() {
    this.store.noteDraft.set(null);
    if (typeof window !== 'undefined') {
      window.removeEventListener('scroll', this.schedulePhoneHeader);
      cancelAnimationFrame(this.scrollFrame);
      cancelAnimationFrame(this.headerFrame);
    }
  }
  isSaving = signal(false);
  readonly isOpeningEditor = signal(false);
  saveStatus = signal(false);

  constructor() {
    if (this.tutorial) {
      effect(() => {
        const label = tutorialSteps[this.tutorial!.step()].sheetPage;
        const page = SHEET_PAGES.find(page => page.label === label);
        if (page) untracked(() => this.switchPage(page.id, false));
      });
    }
    if (typeof window !== 'undefined') {
      this.lastHeaderScroll = Math.max(0, window.scrollY);
      this.zone.runOutsideAngular(() => window.addEventListener('scroll', this.schedulePhoneHeader, { passive: true }));
    }
    effect(() => {
      if (!this.pages().some(page => page.id === this.currentPage())) this.switchPage(1, false);
    });
    effect(() => { this.compact(); this.syncOverview(); });
    effect(() => {
      const mode = this.layout.mode();
      const page = untracked(() => this.currentPage());
      if (mode !== this.previousMode && typeof window !== 'undefined') {
        this.lastHeaderScroll = Math.max(0, window.scrollY);
        this.revealPhoneStatus();
        this.viewportScroll.set(this.previousMode, window.scrollY);
        const top = this.viewportScroll.get(mode);
        if (top !== undefined && !this.element.nativeElement.querySelector('dialog[open], [aria-modal="true"]')) {
          cancelAnimationFrame(this.scrollFrame);
          this.scrollFrame = requestAnimationFrame(() => {
            if (this.currentPage() === page && this.layout.mode() === mode) {
              window.scrollTo({ top, behavior: 'instant' });
              this.lastHeaderScroll = Math.max(0, window.scrollY);
            }
          });
        }
      }
      this.previousMode = mode;
    });
    afterRenderEffect(onCleanup => {
      const chrome = this.chrome()?.nativeElement;
      const identity = this.identity()?.nativeElement;
      const status = this.status()?.nativeElement;
      const tabs = this.tabs()?.nativeElement;
      if (!chrome || !identity || !status || !tabs || typeof ResizeObserver === 'undefined') return;
      const measure = () => {
        const chromeHeight = `${chrome.getBoundingClientRect().height}px`;
        const identityHeight = `${identity.getBoundingClientRect().height}px`;
        const statusHeight = status.offsetHeight;
        this.phoneStatusHeight.set(statusHeight);
        const tabsHeight = `${tabs.getBoundingClientRect().height}px`;
        const style = this.element.nativeElement.style;
        if (style.getPropertyValue('--sheet-chrome-height') !== chromeHeight) style.setProperty('--sheet-chrome-height', chromeHeight);
        if (style.getPropertyValue('--sheet-identity-height') !== identityHeight) style.setProperty('--sheet-identity-height', identityHeight);
        if (style.getPropertyValue('--sheet-status-height') !== `${statusHeight}px`) {
          style.setProperty('--sheet-status-height', `${statusHeight}px`);
        }
        if (style.getPropertyValue('--sheet-tabs-height') !== tabsHeight) style.setProperty('--sheet-tabs-height', tabsHeight);
      };
      onCleanup(observeResizeAfterFrame([chrome, identity, status, tabs], measure));
    });
    afterRenderEffect(onCleanup => {
      const content = this.content()?.nativeElement;
      if (!content || typeof ResizeObserver === 'undefined') return;
      const measure = () => this.layout.contentColumns.set(sheetColumnCapacity(content.getBoundingClientRect().width));
      onCleanup(observeResizeAfterFrame([content], measure));
    });
    afterNextRender(() => {
      if (typeof MutationObserver !== 'undefined') {
        const observer = new MutationObserver(() => this.syncOverview());
        observer.observe(this.element.nativeElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
        this.destroyRef.onDestroy(() => observer.disconnect());
      }
    });
    this.restService.report.set(null);
    // Track the initial state as "saved"
    const initialData = this.characterData();
    if (initialData && !this.sharedCharacter() && !this.store.nativeSave && initialData.character?.characterUuid) {
      // Capture the loaded revision before the user edits, rather than accepting a newer version at save time.
      this.fallbackVersion = this.library.get(initialData.character.characterUuid).then(record => record?.version ?? 0);
    }
    if (initialData) {
      this.unsavedChangesGuard.setLastSavedState(initialData);
    }
  }

  navigateToFeatures(targetId: string) {
    const page = sheetPageForAnchor(targetId);
    if (!this.isPageVisible(page)) return;
    this.store.setFeatureScrollTarget(targetId);
    this.switchPage(page, false);
  }

  onInspirationChanged(newValue: boolean) {
    const character = this.characterData();
    if (character?.character) {
      character.character.hasInspiration = newValue;
      // Trigger a save update for the changed value
      // The component will detect changes on next save
    }
  }

  onCharacterRested(restType: 'short' | 'long') { return this.confirmRest(restType); }

  readonly tutorialMoving = signal(false);
  async moveTutorial(step: number | null) {
    if (!this.tutorial || this.tutorialMoving() || this.isSaving()) return;
    this.tutorialMoving.set(true);
    try {
      if (this.hasUnsavedChanges()) {
        await this.quickSave();
        if (!this.saveStatus()) return;
      }
      if (await this.tutorial.navigate(step) && typeof window !== 'undefined') {
        this.revealPhoneStatus();
        window.scrollTo({ top: 0, behavior: 'instant' });
        this.lastHeaderScroll = Math.max(0, window.scrollY);
      }
    } catch (error) {
      void this.dialogs.alert(String(error));
    } finally { this.tutorialMoving.set(false); }
  }

  async editCharacter() {
    if (this.viewOnly() || this.isSaving() || this.isOpeningEditor() || !this.characterData()) return;
    this.isOpeningEditor.set(true);
    try {
      await this.quickSave();
      const id = this.store.nativeCharacterId() ?? this.characterData()?.character?.characterUuid;
      const shared = this.sharedCharacter();
      if (this.saveStatus() && this.tutorial) await this.router.navigateByUrl('/tutorial/creator');
      else if (this.saveStatus() && id) await this.router.navigate(shared
        ? ['/shared-characters', shared.ownerUid, id, 'edit'] : ['/characters', id, 'edit']);
    } finally {
      this.isOpeningEditor.set(false);
    }
  }

  async quickSave(): Promise<void> {
    if (this.viewOnly() || this.isSaving()) return;
    this.store.applyNoteDraft();
    const data = this.characterData();
    if (!data || this.isSaving()) return;
    const character = structuredClone(data);
    this.isSaving.set(true);
    this.saveStatus.set(false);
    try {
      if (this.store.nativeSave) {
        await this.store.nativeSave(character);
      } else {
        if (this.sharedCharacter()) throw new Error('Shared character session expired. Reload the sheet.');
        // A standalone sheet can be saved to the local library.
        const id = character.character?.characterUuid;
        if (!id) throw new Error('Character ID is missing.');
        this.fallbackVersion ??= this.library.get(id).then(record => record?.version ?? 0);
        const version = await this.library.save(character, await this.fallbackVersion);
        this.fallbackVersion = Promise.resolve(version);
      }
      this.unsavedChangesGuard.setLastSavedState(character);
      this.saveStatus.set(true);
    } catch (error) { void this.dialogs.alert('Save failed: ' + String(error)); }
    finally { this.isSaving.set(false); }
  }

  performShortRest() { return this.confirmRest('short'); }
  performLongRest() { return this.confirmRest('long'); }
  private restPending = false;
  private async confirmRest(type: 'short' | 'long') {
    const character = this.characterData();
    if (!character || this.restPending) return;
    this.restPending = true;
    try {
      const before = JSON.stringify(character);
      const dawn = previewDawn(character);
      const changes = this.restService.previewRest(character, type);
      const description = type === 'long'
        ? 'You heal to full HP and restore all spent Hit Dice. Any temporary HP fade away. Check below to see what else you regain.'
        : 'Some abilities and spell slots recharge on a short rest. If you spend Hit Dice to heal, update your HP and Hit Dice yourself.';
      const accepted = await this.dialogs.confirm(description + '\n\n' + (changes.join('\n') || 'No resources need restoring.'),
        type === 'long' ? 'Preview Long Rest' : 'Preview Short Rest', 'Apply Rest', dawn);
      if (!accepted) return;
      if (this.characterData() !== character || JSON.stringify(character) !== before) {
        await this.dialogs.alert('The character changed while the preview was open. Open the rest preview again.');
        return;
      }
      if (type === 'long') this.restService.performLongRest(character, dawn);
      else this.restService.performShortRest(character, dawn);
      this.store.setCharacter(structuredClone(character));
    } finally { this.restPending = false; }
  }
}
