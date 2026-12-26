import { AppDialogService } from '../services/app-dialog.service';
import { CharacterNoticeComponent } from './character-notice.component';
import { UiIconComponent } from '../ui-icon.component';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal } from '@angular/core';
import { CharacterSharingService } from './character-sharing.service';
import type { AccessRole, SharedCharacterKey } from './sync/firebase-character-shares';

@Component({
  selector: 'app-shared-character-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CharacterNoticeComponent, UiIconComponent],
  template: `
    @if (accessRevoked()) {
      <app-character-notice title="Access removed" detail="This character is no longer shared with you."
        label="Back to Characters" [busy]="busy()" (act)="refresh.emit()" />
    } @else if (editAccessRemoved() && !viewOnly()) {
      <app-character-notice title="Editing access removed" detail="You can still view this character."
        label="Open Sheet" [busy]="busy()" (act)="refresh.emit()" />
    } @else {
      <button type="button" class="inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-semibold text-on-surface-variant hover:bg-surface-container"
        aria-haspopup="dialog" [disabled]="busy()" (click)="showAccess()">
        <app-ui-icon [name]="viewOnly() ? 'eye' : 'link'" />
        {{ viewOnly() ? 'View Only' : 'Shared · Can Edit' }}
        <app-ui-icon name="info" />
      </button>
      @if (editAccessRemoved()) {
        <p role="status" class="px-2 pb-2 text-sm">Editing access removed. You can still view this character.</p>
      }
      @if (updateAvailable()) {
        <app-character-notice [revision]="character().ownerUid + '/' + character().characterId + '/' + $safeNavigationMigration(latest()?.version)"
          [dirty]="dirty()" [temporary]="viewOnly()" [busy]="busy()" (act)="refresh.emit()" />
      }
    }
  `,
})
export class SharedCharacterBannerComponent {
  readonly character = input.required<SharedCharacterKey>();
  readonly loadedVersion = input.required<number>();
  readonly viewOnly = input(false);
  private readonly dialogs = inject(AppDialogService);
  readonly dirty = input(false);
  readonly busy = input(false);
  readonly accessRevoked = input(false);
  readonly editAccessRemoved = input(false);
  readonly accessChanged = output<AccessRole | null>();
  readonly refresh = output<void>();
  private readonly sharing = inject(CharacterSharingService);
  protected readonly latest = signal<(SharedCharacterKey & { version: number }) | null>(null);
  readonly updateAvailable = computed(() => {
    const latest = this.latest();
    const key = this.character();
    return !!latest && latest.ownerUid === key.ownerUid && latest.characterId === key.characterId
      && latest.version > this.loadedVersion();
  });

  async showAccess() {
    const key = this.character();
    const title = this.viewOnly() ? 'View Only' : 'Shared · Can Edit';
    const message = this.viewOnly()
      ? 'You can try changes on this sheet. They are lost when you reload or leave.'
      : 'Everyone with access sees your saved changes. Reload to get the latest saved version.';
    const closed = await this.dialogs.alertWithAction(message, title, 'Reload', 'Close');
    if (!closed && this.character() === key && !this.busy() && !this.accessRevoked() && !(this.editAccessRemoved() && !this.viewOnly())) {
      this.refresh.emit();
    }
  }

  constructor() {
    effect(onCleanup => {
      const { ownerUid, characterId } = this.character();
      this.sharing.syncCompleted();
      this.sharing.changed();
      let active = true;
      onCleanup(() => { active = false; });
      void this.sharing.sharedStatus({ ownerUid, characterId }).then(status => {
        if (!active) return;
        this.latest.set(status ? { ownerUid, characterId, version: status.version } : null);
        this.accessChanged.emit(status?.role ?? null);
      }).catch(() => { /* Keep the last known state during a connection failure. */ });
    });
  }
}
