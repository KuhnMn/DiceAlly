import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { CharacterSharingService } from './character-sharing.service';
import type { SharedCharacterKey } from './sync/firebase-character-shares';

@Component({
  selector: 'app-shared-character-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-secondary-container p-2 text-sm text-on-secondary-container">
      <div>
        @if (viewOnly()) {
          <p><strong>View Only</strong> · Changes are discarded when you leave.</p>
        } @else {
          <p><strong>Shared Character</strong> · Saved changes sync for everyone with access.</p>
        }
        <p role="status" class="text-xs font-semibold" [class.sr-only]="!updateAvailable()">
          @if (updateAvailable()) { Updated Version Available }
        </p>
      </div>
      <button type="button" class="rounded-md bg-surface-container px-2 py-1 text-on-surface disabled:opacity-50"
        [class.font-semibold]="updateAvailable()" [disabled]="busy()" (click)="refresh.emit()">Reload Latest</button>
    </div>
  `,
})
export class SharedCharacterBannerComponent {
  readonly character = input.required<SharedCharacterKey>();
  readonly loadedVersion = input.required<number>();
  readonly viewOnly = input(false);
  readonly busy = input(false);
  readonly refresh = output<void>();
  private readonly sharing = inject(CharacterSharingService);
  private readonly latest = signal<(SharedCharacterKey & { version: number }) | null>(null);
  readonly updateAvailable = computed(() => {
    const latest = this.latest();
    const key = this.character();
    return !!latest && latest.ownerUid === key.ownerUid && latest.characterId === key.characterId
      && latest.version > this.loadedVersion();
  });

  constructor() {
    effect(onCleanup => {
      const { ownerUid, characterId } = this.character();
      this.sharing.syncCompleted();
      this.sharing.changed();
      let active = true;
      onCleanup(() => { active = false; });
      void this.sharing.sharedRevision({ ownerUid, characterId }).then(version => {
        if (active) this.latest.set(typeof version === 'number' ? { ownerUid, characterId, version } : null);
      }).catch(() => {
        if (active) this.latest.set(null);
      });
    });
  }
}
