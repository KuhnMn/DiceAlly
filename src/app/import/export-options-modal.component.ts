import { UiIconComponent } from '../ui-icon.component';
import { Component, inject, input, output, signal, effect, computed } from '@angular/core';
import { CharacterLibraryService } from '../characters/character-library.service';
import { CharacterAccessComponent } from './character-access.component';
import { ExportedCharacter } from '../models/character.model';

type ExportMode = 'select' | 'json' | 'share';

@Component({
  selector: 'app-export-options-modal',
  imports: [UiIconComponent, CharacterAccessComponent],
  template: `
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" (click)="close.emit()">
      <section role="dialog" aria-modal="true" aria-labelledby="character-export-title"
        class="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-lg bg-surface-container-highest p-4 sm:p-6"
        (click)="$event.stopPropagation()" (keydown.escape)="close.emit()">
        <header class="mb-4 flex items-center justify-between gap-2">
          <h2 id="character-export-title" class="text-xl font-bold">
            {{ mode() === 'select' ? 'Share or Export Character' : mode() === 'json' ? 'JSON Downloaded' : 'Manage Access' }}
          </h2>
          <button type="button" aria-label="Close" (click)="close.emit()" class="min-h-10 min-w-10 rounded-lg text-xl"><app-ui-icon name="close" /></button>
        </header>
        @if (error()) { <p role="alert" class="mb-3 text-sm text-error">{{ error() }}</p> }
        @if (mode() === 'select') {
          <p class="mb-4 break-words font-semibold">{{ characterName() }}</p>
          <div class="space-y-2">
            <button type="button" (click)="mode.set('share')" class="min-h-11 w-full rounded-lg bg-primary-container px-4 font-semibold text-on-primary-container">Manage Access</button>
            <button type="button" (click)="exportJson()" [disabled]="!character()" class="min-h-11 w-full rounded-lg bg-secondary-container px-4 font-semibold text-on-secondary-container disabled:opacity-50">Download JSON</button>
          </div>
        } @else if (mode() === 'json') {
          <p class="mb-4 text-on-surface-variant">Your character has been downloaded as a JSON file.</p>
          <button type="button" (click)="close.emit()" class="min-h-11 w-full rounded-lg bg-primary px-4 font-semibold text-on-primary">Close</button>
        } @else {
          <app-character-access [characterId]="characterId()" />
        }
      </section>
    </div>
  `,
})
export class ExportOptionsModalComponent {
  readonly characterId = input.required<string>();
  readonly close = output<void>();
  private readonly library = inject(CharacterLibraryService);
  readonly mode = signal<ExportMode>('select');
  readonly character = signal<ExportedCharacter | null>(null);
  readonly error = signal('');
  readonly characterName = computed(() => this.character()?.character?.name || 'Character');

  constructor() {
    effect(onCleanup => {
      const id = this.characterId();
      let active = true;
      this.character.set(null);
      void this.library.get(id).then(record => {
        if (active) this.character.set(record?.sheet ?? null);
      }).catch(error => { if (active) this.error.set(String(error)); });
      onCleanup(() => { active = false; });
    });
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
