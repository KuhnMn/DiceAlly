import { IndexedDbContentCache } from '../content/content-cache';
import { activeContentRevision } from '../editor/active-content-revision';
import { requiresContentReimport } from '../content/content-compatibility';
import { SHARE_ROLE_LABEL, SharedCharacterKey } from '../characters/sync/firebase-character-shares';
import { UiIconComponent } from '../ui-icon.component';
import { Component, inject, signal, effect, computed, ChangeDetectionStrategy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { NavigationCancel, NavigationEnd, NavigationError, NavigationSkipped, NavigationStart, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CharacterLibraryService, CharacterSummary, CharacterImportResult } from '../characters/character-library.service';

import { CharacterSharingService, SharePreview } from '../characters/character-sharing.service';

import { ThemePickerComponent } from '../theme-picker.component';
import { ExportOptionsModalComponent } from './export-options-modal.component';
import { CatalogDialogComponent } from '../editor/catalog-dialog.component';
import { RemoveEntryDialogComponent } from '../editor/remove-entry-dialog.component';
import { LibraryNavigationComponent } from '../library-navigation.component';
import { hasOpenedTutorial } from '../tutorial/tutorial-visit';

@Component({
  selector: 'app-import',
  imports: [CatalogDialogComponent, ThemePickerComponent, LibraryNavigationComponent, UiIconComponent, CommonModule, FormsModule, RouterLink, ExportOptionsModalComponent, RemoveEntryDialogComponent],
  template: `
    <app-library-navigation />
    <main class="home-screen max-w-[1000px] mx-auto mb-8 p-4">
      @let dataStatus = gameDataStatus();
      @if (dataStatus === 'missing' || dataStatus === 'outdated') {
        <a routerLink="/content" class="mb-4 flex items-center gap-3 rounded-xl bg-primary-container p-3 text-on-primary-container hover:brightness-110 focus-visible:outline-2 focus-visible:outline-primary">
          <app-ui-icon name="stack" class="text-xl" />
          <span class="min-w-0 flex-1">
            <strong class="block text-sm">{{ dataStatus === 'missing' ? 'Import Game Data' : 'Update Game Data' }}</strong>
            <span class="block text-xs">{{ dataStatus === 'missing' ? 'Add rules for the Class Wizard, spells and features.' : 'Refresh your library to use it in the Creator.' }}</span>
          </span>
          <app-ui-icon name="right" />
        </a>
      }
      @if (copyMessage(); as message) { <p role="status" class="mb-4 rounded-lg bg-secondary-container p-3 text-sm text-on-secondary-container">{{ message }}</p> }
      @if (!tutorialOpened) {
        <a routerLink="/tutorial" class="mb-6 flex items-center gap-3 rounded-xl border border-outline-variant bg-surface-container p-3 hover:bg-surface-container-high">
          <app-ui-icon name="book" class="shrink-0 text-xl text-primary" />
          <span class="min-w-0 flex-1"><strong class="block">Tutorial</strong><span class="text-sm text-on-surface-variant">Practice with a character or browse topics.</span></span>
          <app-ui-icon name="right" class="shrink-0 text-primary" />
        </a>
      }
      @if (library.error()) { <p role="alert" class="mb-4 text-error">{{ library.error() }}</p> }
      @for (issue of library.migrationIssues(); track issue) { <p role="alert" class="text-error">{{ issue }}</p> }
      <!-- Saved Characters Section -->
      @let characters = savedCharacters();
      @if (characters.length >= 0) {
        <section class="character-library mb-12" aria-labelledby="character-library-title" [attr.aria-busy]="loadingCharacters() || !!openingCharacter()">
          <div class="library-header flex flex-col sm:flex-row justify-between items-start mb-4">
            <div class="library-heading flex flex-col items-start justify-between">
              <h2 id="character-library-title" class="text-3xl font-bold mb-2">Your Characters</h2>
              @if (creatorAvailable || tutorialOpened) {
                <nav aria-label="Character library actions" class="flex flex-wrap gap-2 mb-4">
                  @if (creatorAvailable) {
                    <button type="button" aria-haspopup="dialog" (click)="choosingSetup.set(true)" class="px-4 py-2 rounded-lg bg-primary text-on-primary text-sm font-semibold hover:opacity-90 transition-opacity">Create Character</button>
                  }
                  @if (tutorialOpened) {
                    <a routerLink="/tutorial" class="inline-flex items-center gap-1.5 rounded-lg border border-outline-variant px-3 py-2 text-sm font-medium hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary">
                      <app-ui-icon name="book" class="text-primary" />Tutorial
                    </a>
                  }
                </nav>
              }
            </div>
            <div class="library-theme mb-8 flex justify-end">
              <div class="text-sm font-medium flex items-center gap-2">
                <span class="theme-caption text-on-surface-variant">Theme:</span>
                <app-theme-picker class="w-48" />
              </div>
            </div>
          </div>

          @if (loadingCharacters()) {
            <p role="status" class="mb-4 flex items-center gap-2 text-sm text-on-surface-variant"><app-ui-icon name="loader" class="animate-spin" />Loading characters…</p>
          }
          @if (openingCharacter()) { <p role="status" class="mb-4 flex items-center gap-2 text-sm text-on-surface-variant"><app-ui-icon name="loader" class="animate-spin" />Opening character…</p> }
          @if (characters.length > 0) {
            <ul class="character-list grid grid-cols-1 md:grid-cols-2 gap-4" aria-label="Saved characters">
              @for (char of characters; track char.characterId) {
                <ng-container *ngTemplateOutlet="characterCard; context: { $implicit: char, shared: undefined }" />
              }
            </ul>
            <div class="mt-4 text-xs text-on-surface-variant">
              Storage used: {{ getStorageUsage() | number:'1.2-2' }} KB
            </div>
          } @else if (!loadingCharacters()) {
            <div class="bg-surface-container-low p-6 rounded-lg text-center">
              <p class="text-on-surface-variant">No saved characters yet. Create one above or import one below.</p>
            </div>
          }
        </section>
      }

      <ng-template #characterCard let-char let-shared="shared">
        <li class="character-card min-w-0 bg-surface-container border-2 border-outline-variant rounded-lg p-4 hover:bg-surface-container-high transition-colors" [attr.aria-busy]="!shared && openingCharacter()?.id === char.characterId">
          <div class="character-header mb-3 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
            <div class="min-w-0 flex-1 basis-24">
              <div class="character-title">
                <h3 class="text-lg font-semibold text-on-surface [overflow-wrap:anywhere]">{{ char.name }}</h3>
                <p class="character-level text-sm text-on-surface-variant">Level {{ char.level }}</p>
              </div>
              <p class="character-description text-sm text-on-surface-variant [overflow-wrap:anywhere]">{{ char.description }}</p>
              @if (shared) {
                <p class="mt-1 text-xs text-on-surface-variant [overflow-wrap:anywhere]">Shared by {{ shared.ownerName }}</p>
              }
            </div>
            <div class="ml-auto flex max-w-full flex-col items-end gap-1">
              @if (shared) {
                <span class="rounded-full px-2 py-1 text-xs font-semibold"
                  [class.bg-secondary-container]="shared.role === 'view'" [class.text-on-secondary-container]="shared.role === 'view'"
                  [class.bg-tertiary-container]="shared.role === 'edit'" [class.text-on-tertiary-container]="shared.role === 'edit'">{{ shared.roleLabel }}</span>
              } @else if (sharedCounts()[char.characterId]; as count) {
                <span class="rounded-full bg-secondary-container px-2 py-1 text-xs text-on-secondary-container">Shared with {{ count }} {{ count === 1 ? 'person' : 'people' }}</span>
              }
              <p class="character-date whitespace-nowrap text-xs text-on-surface-variant">{{ formatDate(char.lastModified) }}</p>
            </div>
          </div>
          <div class="character-actions grid gap-2" [class.character-actions-view]="shared?.role === 'view'"
            [class.grid-cols-3]="shared?.role === 'edit' || (!shared && creatorAvailable)" [class.grid-cols-2]="shared?.role === 'view' || (!shared && !creatorAvailable)">
            @if (shared) {
              <a [routerLink]="shared.path" class="col-span-full flex items-center justify-center gap-2 px-4 py-2 bg-primary text-on-primary font-medium rounded text-sm hover:bg-primary-container transition-colors">Load</a>
              @if (shared.role === 'edit') {
                <a [routerLink]="[...shared.path, 'edit']" class="flex items-center justify-center gap-1 px-2 py-2 rounded bg-secondary-container text-on-secondary-container text-center text-sm">Edit</a>
              }
              <button type="button" class="px-2 py-2 bg-secondary-container text-on-secondary-container font-medium rounded text-sm hover:bg-secondary transition-colors"
                (click)="copyingSharedCharacter.set({ ownerUid: shared.ownerUid, characterId: char.characterId, name: char.name })">Copy</button>
              <button type="button" class="px-2 py-2 bg-rose-container text-on-rose-container font-medium rounded text-sm hover:bg-rose transition-colors"
                [disabled]="removingShared()" (click)="pendingSharedRemoval.set(shared)">Remove</button>
            } @else {
              <button
                (click)="loadCharacter(char.characterId)"
                [disabled]="!!openingCharacter()"
                class="col-span-full flex items-center justify-center gap-2 px-4 py-2 bg-primary text-on-primary font-medium rounded text-sm hover:bg-primary-container transition-colors disabled:opacity-60"
              >
                @if (openingCharacter()?.id === char.characterId && !openingCharacter()?.editing) { <app-ui-icon name="loader" class="animate-spin" />Opening… } @else { Load }
              </button>
              @if (creatorAvailable) { <a [routerLink]="openingCharacter() ? null : ['/characters', char.characterId, 'edit']" [attr.aria-disabled]="openingCharacter() ? true : null" [attr.tabindex]="openingCharacter() ? -1 : null" class="flex items-center justify-center gap-1 px-2 py-2 rounded bg-secondary-container text-on-secondary-container text-center text-sm" [class.opacity-60]="!!openingCharacter()">@if (openingCharacter()?.id === char.characterId && openingCharacter()?.editing) { <app-ui-icon name="loader" class="animate-spin" /><span class="sr-only">Opening character editor…</span> } @else { Edit }</a> }
              <button
                (click)="downloadCharacter(char.characterId)"
                class="px-2 py-2 bg-secondary-container text-on-secondary-container font-medium rounded text-sm hover:bg-secondary transition-colors"
              >
                Share / Export
              </button>
              <button
                (click)="requestDeleteCharacter(char)"
                [disabled]="deleting() || !!openingCharacter()"
                class="px-2 py-2 bg-rose-container text-on-rose-container font-medium rounded text-sm hover:bg-rose transition-colors"
              >
                Delete
              </button>
            }
          </div>
          <p class="character-id text-on-surface-variant text-xs pt-2 [overflow-wrap:anywhere]">Id: {{ char.characterId }}</p>
        </li>
      </ng-template>

      @if (sharing.available()) {
        <section class="character-library mb-12" aria-labelledby="shared-characters-title">
          <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 id="shared-characters-title" class="text-2xl font-bold">Shared Characters</h2>
            <button type="button" class="min-h-10 rounded-lg border border-outline-variant px-3 text-sm"
              [disabled]="loadingShared()" (click)="reloadShared()">Refresh</button>
          </div>
          @if (sharedError()) { <p role="alert" class="text-sm text-error">{{ sharedError() }}</p> }
          @else if (loadingShared() && !sharedCards().length) { <p role="status" class="text-sm">Loading shared characters…</p> }
          @if (sharedCards().length) {
            <ul class="character-list grid grid-cols-1 gap-4 md:grid-cols-2" aria-label="Shared characters">
              @for (card of sharedCards(); track card.key) {
                <ng-container *ngTemplateOutlet="characterCard; context: { $implicit: card.summary, shared: card }" />
              }
            </ul>
          } @else if (!loadingShared() && !sharedError()) {
            <p class="text-sm text-on-surface-variant">Enter a Share Code to open a character shared with you.</p>
          }
        </section>
      }

      <!-- Import Section -->
      <section class="character-import border-t-2 border-outline pt-8" aria-labelledby="character-import-title">
        <h2 id="character-import-title" class="text-3xl font-bold mb-2">Import Character</h2>
        <p class="text-on-surface-variant mb-6">Load a character from a JSON file or a Share Code</p>

        <!-- URL Import -->
        <div class="share-code-import mb-6">
          <label class="block">
            <span class="block text-sm font-medium mb-3">Import Share Code</span>
            <div class="flex gap-2">
              <input
                [(ngModel)]="importUrl"
                type="text"
                (keydown.enter)="importFromUrl()"
                placeholder="K7MP-4R2A-BCDE-FGHJ"
                autocapitalize="characters"
                spellcheck="false"
                class="min-w-0 flex-1 px-4 py-2 border-2 border-outline-variant rounded focus:ring-2 focus:ring-primary focus:border-primary outline-none bg-surface text-on-surface"
              />
              <button
                (click)="importFromUrl()"
                [disabled]="!importUrl.trim() || isLoadingUrl()"
                class="px-6 py-2 bg-primary text-on-primary font-semibold rounded hover:bg-primary-container transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                @if (isLoadingUrl()) {
                  <span class="inline-block animate-spin"><app-ui-icon name="loader" /></span>
                } @else {
                  Review Code
                }
              </button>
            </div>
            <p class="text-xs text-on-surface-variant mt-2">Enter a one-time code to open a shared character or import your own copy.</p>
          </label>
        </div>

        @if (sharePreview(); as preview) {
          <section aria-label="Review Share Code" class="mb-4 rounded-lg border border-outline-variant bg-surface-container-low p-3">
            <h3 class="font-semibold [overflow-wrap:anywhere]">{{ preview.invitation.name }} · {{ roleLabel[preview.invitation.role] }}</h3>
            <p class="mb-3 text-sm text-on-surface-variant [overflow-wrap:anywhere]">Shared by {{ preview.invitation.ownerName }}</p>
            <div class="flex flex-wrap gap-2">
              <button type="button" class="rounded-lg bg-primary px-4 py-2 font-semibold text-on-primary"
                [disabled]="isLoadingUrl()" (click)="acceptShare()">{{ preview.invitation.role === 'copy' ? 'Import as New' : 'Accept Access' }}</button>
              <button type="button" class="rounded-lg border border-outline-variant px-4 py-2"
                [disabled]="isLoadingUrl()" (click)="sharePreview.set(null)">Cancel</button>
            </div>
          </section>
        }

        @if (importError(); as error) {
          <div class="mb-6 p-4 bg-error-container text-on-error-container rounded-lg">
            <p class="font-semibold mb-2">{{ error.message }}</p>
            @if (error.code === 'IMPORT_CONFLICT') {
              <div class="flex flex-row gap-2">
                              <button
                (click)="confirmOverride()"
                class="mt-2 px-4 py-2 bg-rose-container text-on-rose-container font-medium rounded text-sm hover:opacity-90 transition-opacity"
              >
                Override and Load
              </button>
                <button
                (click)="clearImportError()"
                class="mt-2 px-4 py-2 bg-rose text-on-rose font-medium rounded text-sm hover:opacity-90 transition-opacity"
              >
                Cancel
              </button>
              </div>

            }
          </div>
        }

        <div class="import-methods">
          <label class="block">
            <span class="block text-sm font-medium mb-3">Upload File</span>
            <div
              class="upload-desktop border-2 border-dashed border-outline-variant rounded-lg p-8 text-center cursor-pointer hover:bg-surface-container transition-colors"
              (click)="fileInput.click()"
              (drop)="onDrop($event)"
              (dragover)="$event.preventDefault()"
            >
              <p class="text-on-surface-variant">Drop a JSON file here or click to browse</p>
            </div>
            <button
              type="button"
              class="upload-mobile w-full px-4 py-3 bg-secondary-container text-on-secondary-container font-semibold rounded hover:bg-secondary transition-colors"
              (click)="fileInput.click()"
            >
              Choose JSON File
            </button>
            <input
              #fileInput
              hidden
              type="file"
              accept="application/json"
              (change)="onFile($event)"
            />
          </label>
          <div class="mt-4 border-t border-outline-variant pt-4">
            <button type="button" (click)="legacyFileInput.click()" [disabled]="isConvertingLegacy()"
              class="flex w-full items-center justify-center gap-2 rounded bg-secondary-container px-4 py-3 font-semibold text-on-secondary-container disabled:opacity-50">
              @if (isConvertingLegacy()) { <span class="inline-flex animate-spin"><app-ui-icon name="loader" /></span> }
              {{ isConvertingLegacy() ? 'Converting old export…' : 'Import old app export' }}
            </button>
            <input #legacyFileInput hidden type="file" accept=".json,application/json" (change)="onFile($event, true)" />
            <p class="mt-2 text-xs text-on-surface-variant">Converts old app JSON, merges sources, and matches entries against your installed game data.</p>
          </div>
        </div>
      </section>

      <!-- Export Options Modal -->
      @if (pendingDeletion(); as character) {
        <app-remove-entry-dialog [name]="character.name" action="Delete"
          message="This character and its notes will be removed from this device."
          (cancelled)="pendingDeletion.set(null)" (confirmed)="confirmDeleteCharacter()" />
      }
      @if (pendingSharedRemoval(); as character) {
        <app-remove-entry-dialog [name]="character.summary.name" action="Remove"
          message="This ends your access to the shared character. The owner keeps the character."
          (cancelled)="pendingSharedRemoval.set(null)" (confirmed)="confirmRemoveShared()" />
      }
      @let sharedCopy = copyingSharedCharacter();
      @let exportId = exportingCharacterId();
      @if (sharedCopy || exportId) {
        <app-export-options-modal
          [characterId]="sharedCopy?.characterId ?? exportId!"
          [sharedCharacter]="sharedCopy"
          (close)="closeExportModal()"
          (copied)="onCharacterCopied($event)"
        />
      }
      @if (choosingSetup()) {
        @let needsData = dataStatus === 'missing' || dataStatus === 'outdated';
        <app-catalog-dialog title="Create Character" subtitle="" [compact]="true" (closed)="choosingSetup.set(false)">
          <div class="grid gap-3">
            <button type="button" (click)="startGuidedSetup()" class="flex items-center gap-3 rounded-xl border border-primary bg-primary-container p-4 text-left text-on-primary-container hover:brightness-110 focus-visible:outline-2 focus-visible:outline-primary">
              <app-ui-icon name="wand" class="shrink-0 text-xl" />
              <span class="min-w-0 flex-1">
                <span class="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <strong>Guided Setup</strong>
                  @if (!needsData) { <span class="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-on-primary">Recommended</span> }
                </span>
                <span class="mt-1 block text-sm">Choose your class, species and background. Review what the Class Wizard fills in.</span>
                @if (needsData) {
                  <span class="mt-2 block text-sm font-semibold">{{ dataStatus === 'missing' ? 'Import' : 'Update' }} Game Data first</span>
                }
              </span>
              <app-ui-icon name="right" class="shrink-0" />
            </button>
            <a routerLink="/characters/new" class="flex items-center gap-3 rounded-xl border border-outline-variant bg-surface-container p-4 hover:bg-surface-container-high focus-visible:outline-2 focus-visible:outline-primary">
              <app-ui-icon name="edit" class="shrink-0 text-xl" />
              <span class="min-w-0 flex-1">
                <strong>Manual Setup</strong>
                <span class="mt-1 block text-sm text-on-surface-variant">Start with a blank sheet. You can open the wizard later.</span>
              </span>
              <app-ui-icon name="right" class="shrink-0" />
            </a>
          </div>
        </app-catalog-dialog>
      }
    </main>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './import.component.css',
})
export class ImportComponent {
  protected readonly tutorialOpened = hasOpenedTutorial();
  readonly gameDataStatus = signal<'unknown' | 'missing' | 'outdated' | 'ready'>('unknown');
  protected library = inject(CharacterLibraryService);
  readonly creatorAvailable = true;
  readonly choosingSetup = signal(false);

  startGuidedSetup() {
    const status = this.gameDataStatus();
    if (status === 'missing' || status === 'outdated') return this.router.navigateByUrl('/content');
    return this.router.navigateByUrl('/characters/new', { info: 'guided-setup' });
  }

  private reloadVersion = 0;
  protected readonly sharing = inject(CharacterSharingService);
  readonly roleLabel = SHARE_ROLE_LABEL;
  readonly sharePreview = signal<SharePreview | null>(null);
  readonly sharedCharacters = signal<Awaited<ReturnType<CharacterSharingService['sharedCharacters']>>>([]);
  readonly sharedCards = computed(() => this.sharedCharacters().map(({ ownerUid, characterId, summary, access }) => ({
    key: ownerUid + '/' + characterId,
    ownerUid,
    characterId,
    role: access.role,
    roleLabel: SHARE_ROLE_LABEL[access.role],
    ownerName: access.ownerName,
    path: ['/shared-characters', ownerUid, characterId],
    summary: { ...summary, characterId },
  })));
  readonly copyingSharedCharacter = signal<(SharedCharacterKey & { name: string }) | null>(null);
  readonly copyMessage = signal('');
  readonly pendingSharedRemoval = signal<ReturnType<ImportComponent['sharedCards']>[number] | null>(null);
  readonly removingShared = signal(false);
  readonly loadingShared = signal(false);
  readonly sharedError = signal('');
  readonly sharedCounts = signal<Record<string, number>>({});
  private sharedRequest = 0;
  private router = inject(Router);

  importUrl = '';
  savedCharacters = signal<CharacterSummary[]>([]);
  readonly loadingCharacters = signal(true);
  readonly openingCharacter = signal<{ id: string; editing: boolean } | null>(null);
  importError = signal<{ code: string; message: string } | null>(null);
  pendingImport = signal<{ json: string; legacy: boolean } | null>(null);
  readonly isConvertingLegacy = signal(false);
  isLoadingUrl = signal<boolean>(false);
  exportingCharacterId = signal<string | null>(null);
  pendingDeletion = signal<CharacterSummary | null>(null);
  deleting = signal(false);

  constructor() {
    if (typeof indexedDB !== 'undefined') {
      void activeContentRevision(new IndexedDbContentCache()).then(revision => {
        this.gameDataStatus.set(!revision ? 'missing' : requiresContentReimport(revision) ? 'outdated' : 'ready');
      }).catch(() => { /* Keep the Game Data tab available without guessing the installation state. */ });
    }
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationStart) {
        const segments = this.router.parseUrl(event.url).root.children['primary']?.segments ?? [];
        if (segments[0]?.path === 'characters' && segments[1] && segments[1].path !== 'new') {
          this.openingCharacter.set({ id: segments[1].path, editing: segments[2]?.path === 'edit' });
        }
      } else if (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError || event instanceof NavigationSkipped) {
        this.openingCharacter.set(null);
      }
    });
    effect(() => {
      if (this.sharing.available()) {
        this.sharing.changed();
        this.sharing.syncCompleted();
        void this.reloadShared();
      } else {
        this.sharedRequest++;
        this.loadingShared.set(false);
        this.sharedError.set('');
        this.pendingSharedRemoval.set(null);
        this.copyingSharedCharacter.set(null);
        this.sharedCharacters.set([]);
        this.sharedCounts.set({});
        this.sharePreview.set(null);
      }
    });
    // Watch for save events and reload
    effect(() => {
      this.library.changed();
      this.reload();
    });
  }

  async reload() {
    const request = ++this.reloadVersion;
    this.loadingCharacters.set(true);
    try {
      const characters = await this.library.summaries();
      if (request === this.reloadVersion) this.savedCharacters.set(characters);
    } catch (error) { if (request === this.reloadVersion) this.library.error.set(String(error)); }
    finally { if (request === this.reloadVersion) this.loadingCharacters.set(false); }
  }

  async onFile(event: Event, legacy = false) {
    const input = event.target as HTMLInputElement;
    if (input.files?.[0]) await this.importFile(input.files[0], legacy);
    input.value = '';
  }

  async onDrop(event: DragEvent) {
    event.preventDefault();
    const file = event.dataTransfer?.files[0];
    if (file) await this.importFile(file);
  }

  private async importFile(file: File, legacy = false) {
    if (this.isConvertingLegacy()) return;
    this.isConvertingLegacy.set(legacy);
    try {
      const json = await file.text();
      const result = legacy ? await this.library.importLegacyCharacterFromJson(json)
        : await this.library.importCharacterFromJson(json);
      this.handleImportResult(result, json, legacy);
    } catch (error) {
      this.importError.set({ code: 'UNKNOWN', message: String(error) });
    } finally { this.isConvertingLegacy.set(false); }
  }

  async reloadShared() {
    const request = ++this.sharedRequest;
    this.loadingShared.set(true);
    this.sharedError.set('');
    const results = await Promise.allSettled([
      this.sharing.sharedCharacters().then(entries => {
        if (request === this.sharedRequest) this.sharedCharacters.set(entries);
      }),
      this.sharing.grantCounts().then(counts => {
        if (request === this.sharedRequest) this.sharedCounts.set(counts);
      }),
    ]);
    if (request !== this.sharedRequest) return;
    const failure = results.find(result => result.status === 'rejected');
    if (failure) this.sharedError.set(String(failure.reason));
    this.loadingShared.set(false);
  }

  async confirmRemoveShared() {
    const character = this.pendingSharedRemoval();
    if (!character || this.removingShared()) return;
    this.pendingSharedRemoval.set(null);
    this.removingShared.set(true);
    this.sharedError.set('');
    const key: SharedCharacterKey = { ownerUid: character.ownerUid, characterId: character.characterId };
    try {
      await this.sharing.leave(key);
      this.sharedCharacters.update(entries => entries.filter(entry =>
        entry.ownerUid !== key.ownerUid || entry.characterId !== key.characterId));
      if (this.sharing.available()) void this.reloadShared();
    } catch (error) {
      this.sharedError.set(String(error));
    } finally { this.removingShared.set(false); }
  }

  async importFromUrl() {
    if (!this.importUrl.trim() || this.isLoadingUrl()) return;
    this.isLoadingUrl.set(true);
    this.sharePreview.set(null);
    this.clearImportError();
    try { this.sharePreview.set(await this.sharing.preview(this.importUrl)); }
    catch (error) { this.importError.set({ code: 'UNKNOWN', message: String(error) }); }
    finally { this.isLoadingUrl.set(false); }
  }

  async acceptShare() {
    const preview = this.sharePreview();
    if (!preview || this.isLoadingUrl()) return;
    this.isLoadingUrl.set(true);
    this.clearImportError();
    try {
      const result = await this.sharing.accept(preview);
      if ('ownerUid' in result) {
        this.sharePreview.set(null);
        this.importUrl = '';
        await this.router.navigate(['/shared-characters', result.ownerUid, result.characterId]);
      } else {
        const json = JSON.stringify(result);
        const imported = await this.library.importCharacterFromJson(json);
        this.handleImportResult(imported, json);
        if (imported.success || imported.error?.code === 'IMPORT_CONFLICT') {
          this.sharePreview.set(null);
          this.importUrl = '';
          await this.sharing.finishCopy(preview).catch(() => undefined);
        }
      }
    } catch (error) { this.importError.set({ code: 'UNKNOWN', message: String(error) }); }
    finally { this.isLoadingUrl.set(false); }
  }

  async loadCharacter(characterId: string) {
    if (this.openingCharacter()) return;
    this.openingCharacter.set({ id: characterId, editing: false });
    try { await this.router.navigate(['/characters', characterId]); }
    catch (error) { this.library.error.set(String(error)); }
    finally { this.openingCharacter.set(null); }
  }

  downloadCharacter(characterId: string) {
    this.exportingCharacterId.set(characterId);
  }

  closeExportModal() {
    this.exportingCharacterId.set(null);
    this.copyingSharedCharacter.set(null);
  }

  onCharacterCopied(name: string) {
    this.closeExportModal();
    this.copyMessage.set(`“${name}” was added to Your Characters.`);
  }

  requestDeleteCharacter(character: CharacterSummary) {
    if (!this.deleting()) this.pendingDeletion.set(character);
  }

  async confirmDeleteCharacter() {
    const character = this.pendingDeletion();
    if (!character || this.deleting()) return;
    this.pendingDeletion.set(null);
    this.deleting.set(true);
    this.library.error.set('');
    try { await this.library.delete(character.characterId, character.version); await this.reload(); }
    catch (error) { this.library.error.set(String(error)); }
    finally { this.deleting.set(false); }
  }

  async confirmOverride() {
    const pending = this.pendingImport();
    if (!pending || this.isConvertingLegacy()) return;
    this.isConvertingLegacy.set(pending.legacy);
    try {
      const result = pending.legacy ? await this.library.importLegacyCharacterFromJson(pending.json, true)
        : await this.library.importCharacterFromJson(pending.json, true);
      this.handleImportResult(result, pending.json, pending.legacy);
    } finally { this.isConvertingLegacy.set(false); }
  }

  clearImportError() {
    this.importError.set(null);
    this.pendingImport.set(null);
  }

  private handleImportResult(result: CharacterImportResult, json: string, legacy = false) {
    if (result.success) {
      this.importError.set(null);
      this.pendingImport.set(null);
      this.loadCharacter(result.characterId!);
    } else if (result.error?.code === 'IMPORT_CONFLICT') {
      this.pendingImport.set({ json, legacy });
      this.importError.set({
        code: 'IMPORT_CONFLICT',
        message: result.error.message,
      });
    } else {
      this.importError.set({
        code: result.error?.code || 'UNKNOWN',
        message: result.error?.message || 'Failed to import character',
      });
    }
  }

  getStorageUsage(): number {
    return this.library.storageBytes() / 1024; // Convert to KB
  }

  formatDate(timestamp: number): string {
    const date = new Date(timestamp);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMins = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMs / 3600000);
    const diffDays = Math.floor(diffMs / 86400000);

    if (diffMins < 1) return 'Just now';
    if (diffMins < 60) return `${diffMins}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays < 7) return `${diffDays}d ago`;

    return date.toLocaleDateString();
  }
}
