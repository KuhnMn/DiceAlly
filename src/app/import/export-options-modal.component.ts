import { UiIconComponent } from '../ui-icon.component';
import { Component, Injector, OnDestroy, OnInit, inject, input, output, signal, effect, computed, ChangeDetectionStrategy } from '@angular/core';
import { CharacterLibraryService } from '../characters/character-library.service';
import { CharacterAccessComponent } from './character-access.component';
import { A11yModule } from '@angular/cdk/a11y';
import { ExportedCharacter } from '../models/character.model';
import { CharacterSharingService } from '../characters/character-sharing.service';
import type { SharedCharacterKey } from '../characters/sync/firebase-character-shares';
import { FormsModule } from '@angular/forms';
import { DialogScrollLockService } from '../editor/dialog-scroll-lock.service';

type ExportMode = 'select' | 'json' | 'share' | 'copy';

@Component({
  selector: 'app-export-options-modal',
  imports: [A11yModule, FormsModule, UiIconComponent, CharacterAccessComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" (click)="dismiss()">
      <section role="dialog" aria-modal="true" aria-labelledby="character-export-title"
        class="max-h-[90dvh] w-full max-w-md overflow-y-auto overscroll-contain rounded-lg bg-surface-container-highest p-4 sm:p-6"
        cdkTrapFocus [cdkTrapFocusAutoCapture]="true" (click)="$event.stopPropagation()" (keydown.escape)="dismiss()">
        <header class="mb-4 flex items-start justify-between gap-2">
          <div class="min-w-0">
            <h2 id="character-export-title" class="text-xl font-bold sm:text-2xl">
              {{ mode() === 'select' ? 'Share or Export Character' : mode() === 'json' ? 'JSON Downloaded' : mode() === 'copy' ? copyTitle() : 'Manage Access' }}
            </h2>
            <p class="mt-1 text-sm text-on-surface-variant [overflow-wrap:anywhere]">{{ characterName() }}</p>
          </div>
          <button type="button" aria-label="Close" [disabled]="copying()" cdkFocusInitial (click)="dismiss()"
            class="inline-flex size-10 shrink-0 items-center justify-center rounded-lg text-xl text-on-surface-variant hover:bg-surface-container"><app-ui-icon name="close" /></button>
        </header>
        @if (error()) { <p role="alert" class="mb-3 rounded-lg bg-error-container p-3 text-sm text-on-error-container">{{ error() }}</p> }
        @if (mode() === 'select') {
          <div class="space-y-3">
            <button type="button" (click)="exportJson()" [disabled]="!character()"
              class="flex w-full items-center gap-3 rounded-lg bg-primary-container px-4 py-3 text-left text-on-primary-container hover:brightness-110 disabled:opacity-50">
              <app-ui-icon name="file" class="shrink-0 text-2xl" />
              <span><span class="block font-semibold">Download JSON</span><span class="block text-sm opacity-90">Save to your device</span></span>
            </button>
            <button type="button" (click)="mode.set('share')"
              class="flex w-full items-center gap-3 rounded-lg bg-secondary-container px-4 py-3 text-left text-on-secondary-container hover:brightness-110">
              <app-ui-icon name="link" class="shrink-0 text-2xl" />
              <span><span class="block font-semibold">Manage Access</span><span class="block text-sm opacity-90">Create Share Codes and manage permissions</span></span>
            </button>
            <button type="button" (click)="mode.set('copy')" [disabled]="!character()"
              class="flex w-full items-center gap-3 rounded-lg bg-surface-container px-4 py-3 text-left hover:bg-surface-container-high disabled:opacity-50">
              <app-ui-icon name="copy" class="shrink-0 text-2xl" />
              <span><span class="block font-semibold">Duplicate Character</span><span class="block text-sm text-on-surface-variant">Create a separate character in your library</span></span>
            </button>
          </div>
        } @else if (mode() === 'json') {
          <p class="mb-4 text-on-surface-variant"><app-ui-icon name="check" /> Your character has been downloaded as a JSON file.</p>
          <button type="button" (click)="dismiss()" class="min-h-11 w-full rounded-lg bg-primary px-4 font-semibold text-on-primary">Close</button>
        } @else if (mode() === 'copy') {
          <form class="space-y-3" (ngSubmit)="createCopy()">
            <label class="block text-sm font-semibold">Name
              <input name="copyName" type="text" [ngModel]="copyName()" (ngModelChange)="copyName.set($event)"
                [disabled]="copying()" class="mt-1 min-h-10 w-full rounded-lg border border-outline-variant bg-surface px-3 text-base" />
            </label>
            <p class="text-sm text-on-surface-variant">The copy will appear under Your Characters.</p>
            <div class="flex flex-wrap justify-end gap-2">
              <button type="button" [disabled]="copying()" (click)="cancelCopy()"
                class="min-h-10 rounded-lg bg-surface-container px-3 text-sm font-medium hover:bg-surface-container-high">{{ sharedCharacter() ? 'Cancel' : 'Back' }}</button>
              <button type="submit" [disabled]="copying() || !copyName().trim() || (!sharedCharacter() && !character())"
                class="min-h-10 rounded-lg bg-primary px-4 text-sm font-semibold text-on-primary disabled:opacity-50">{{ copying() ? 'Creating…' : 'Create Copy' }}</button>
            </div>
          </form>
        } @else {
          <app-character-access [characterId]="characterId()" />
          <button type="button" (click)="mode.set('select')"
            class="mt-4 flex min-h-10 items-center gap-2 rounded-lg bg-surface-container px-3 text-sm font-medium hover:bg-surface-container-high">
            <app-ui-icon name="left" /> Back
          </button>
        }
      </section>
    </div>
  `,
})
export class ExportOptionsModalComponent implements OnInit, OnDestroy {
  readonly characterId = input.required<string>();
  readonly sharedCharacter = input<(SharedCharacterKey & { name: string }) | null>(null);
  readonly close = output<void>();
  readonly copied = output<string>();
  private readonly injector = inject(Injector);
  private readonly library = inject(CharacterLibraryService);
  private readonly scrollLock = inject(DialogScrollLockService);
  readonly mode = signal<ExportMode>('select');
  readonly character = signal<ExportedCharacter | null>(null);
  readonly error = signal('');
  readonly characterName = computed(() => this.sharedCharacter()?.name || this.character()?.character?.name || 'Character');
  readonly copyTitle = computed(() => this.sharedCharacter() ? 'Copy Character' : 'Duplicate Character');
  readonly copyName = signal('');
  readonly copying = signal(false);

  constructor() {
    effect(onCleanup => {
      const id = this.characterId();
      const shared = this.sharedCharacter();
      if (shared) {
        this.mode.set('copy');
        this.copyName.set(`${shared.name} (Copy)`);
        return;
      }
      let active = true;
      this.character.set(null);
      void this.library.get(id).then(record => {
        if (active) {
          this.character.set(record?.sheet ?? null);
          if (record) this.copyName.set(`${record.sheet.character?.name || 'Character'} (Copy)`);
        }
      }).catch(error => { if (active) this.error.set(String(error)); });
      onCleanup(() => { active = false; });
    });
  }

  ngOnInit() { this.scrollLock.lock(); }
  ngOnDestroy() { this.scrollLock.unlock(); }

  dismiss() { if (!this.copying()) this.close.emit(); }

  cancelCopy() {
    this.error.set('');
    if (this.sharedCharacter()) this.dismiss();
    else this.mode.set('select');
  }

  async createCopy() {
    const name = this.copyName().trim();
    if (!name || this.copying()) return;
    this.copying.set(true);
    this.error.set('');
    try {
      const shared = this.sharedCharacter();
      const sheet = shared
        ? (await this.injector.get(CharacterSharingService).open(shared)).record.sheet
        : (await this.library.get(this.characterId()))?.sheet;
      if (!sheet) throw new Error('The saved character is no longer available.');
      await this.library.duplicate(sheet, name);
      this.copied.emit(name);
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : String(error));
    } finally { this.copying.set(false); }
  }

  exportJson() {
    const character = this.character();
    if (!character?.character?.characterUuid) return;
    const blob = new Blob([JSON.stringify(character, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${character.character.name}_export.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
    this.mode.set('json');
  }
}
