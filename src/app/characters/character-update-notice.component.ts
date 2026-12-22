import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal } from '@angular/core';
import { CharacterLibraryService } from './character-library.service';
import { CharacterNoticeComponent } from './character-notice.component';

/** Compare persisted edit versions, never the mutable sheet currently being played or edited. */
@Component({
  selector: 'app-character-update-notice',
  imports: [CharacterNoticeComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (available()) {
      <div class="mb-2">
        @if (conflicted() || deleted()) {
          <app-character-notice [title]="(conflicted() ? 'Conflicting Character Versions' : 'Character Deleted') + ' · ' + (characterName() || 'This Character')"
            [detail]="conflicted() ? 'Choose which local or cloud version to keep in account sync.' : 'This character was deleted on another device or tab.'"
            [label]="conflicted() ? 'Review Conflict' : 'Back to Characters'" [busy]="busy()" (act)="act()" />
        } @else {
          <app-character-notice [revision]="characterId() + '/' + latest()" [busy]="busy()" [dirty]="dirty()" (act)="act()" />
        }
      </div>
    }
  `,
})
export class CharacterUpdateNoticeComponent {
  readonly characterId = input<string | null | undefined>();
  readonly characterName = input('');
  readonly loadedVersion = input(0);
  readonly latest = signal(0);
  readonly dirty = input(false);
  readonly busy = input(false);
  readonly refresh = output<void>();
  readonly available = signal(false);
  readonly deleted = signal(false);
  readonly conflicted = signal(false);
  private readonly library = inject(CharacterLibraryService);
  constructor() {
    let previousId: string | null | undefined;
    effect(onCleanup => {
      const id = this.characterId();
      const version = this.loadedVersion();
      this.library.changed();
      let active = true;
      onCleanup(() => { active = false; });
      if (previousId !== id || !version) this.available.set(false);
      previousId = id;
      if (!id || !version) return;
      void this.library.get(id).then(record => {
        if (!active) return;
        this.latest.set(record?.version ?? 0);
        this.deleted.set(!record);
        this.conflicted.set(!!record?.conflict);
        this.available.set(!record || !!record.conflict || record.version > version);
      }).catch(() => { /* Persistence errors are reported by save/sync controls. */ });
    });
  }
  act() {
    if (this.conflicted()) {
      this.library.showSyncConflicts.set(true);
      document.querySelector('[aria-label="Character synchronization"]')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else this.refresh.emit();
  }
}
