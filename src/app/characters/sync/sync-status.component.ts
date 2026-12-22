import { ChangeDetectionStrategy, Component, OnDestroy, computed, inject, input, output, signal } from '@angular/core';
import { CharacterSyncService } from './character-sync.service';
import { AccountService } from '../../auth/account.service';
import { UiIconComponent } from '../../ui-icon.component';
import { CharacterLibraryService } from '../character-library.service';

@Component({
  selector: 'app-sync-status',
  host: {
    '[class.compact]': 'compact()', '[class.details-open]': 'detailsOpen()',
    '(window:online)': 'offline.set(false)', '(window:offline)': 'offline.set(true)',
  },
  styles: [`
    .sync-summary { display: none; }
    .sync-details { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; }
    .sync-details button { min-height: 2.75rem; }
    .sync-state { display: flex; align-items: center; gap: .5rem; min-width: 0; font-weight: 600; }
    .sync-state app-ui-icon { font-size: 1.125rem; color: var(--md-sys-color-primary); }
    .sync-error, .sync-error app-ui-icon { color: var(--md-sys-color-error); }
    :host(.creator) .sync-summary { display: flex; }
    :host(.creator) .sync-details .sync-state,
    :host(.creator:not(.details-open)) .sync-details { display: none; }
    :host(.creator) .sync-details { padding-block: .5rem; border-top: 1px solid var(--md-sys-color-outline-variant); }
    @media (max-width: 1279px) {
      :host(.compact) .sync-summary { display: flex; }
      :host(.compact) .sync-details .sync-state,
      :host(.compact:not(.details-open)) .sync-details { display: none; }
      :host(.compact) .sync-details { padding-block: .5rem; border-top: 1px solid var(--md-sys-color-outline-variant); }
    }
    @media (max-width: 639px) {
      .sync-details .account { order: -1; width: 100%; }
      .sync-details button { flex: 1 0 auto; }
    }
  `],
  imports: [UiIconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="mx-3 rounded-xl border border-outline-variant bg-surface-container-low px-3 text-sm text-on-surface"
      [class.mb-3]="!compact()" aria-label="Character synchronization">
      @let state = status();
      @if (compact()) {
        <button type="button" class="sync-summary min-h-12 w-full items-center justify-between gap-2 text-left text-[.8125rem]"
          [attr.aria-expanded]="detailsOpen()" aria-controls="sync-controls" (click)="detailsOpen.set(!detailsOpen())">
          <span role="status" class="sync-state" [class.sync-error]="attention()" [title]="lastSyncTitle()">
            <app-ui-icon [name]="state.icon" [class.animate-spin]="state.icon === 'loader'" />{{ state.text }}
          </span>
          <span class="flex items-center gap-1 text-xs text-on-surface-variant">{{ detailsOpen() ? 'Hide' : 'Details' }}
            <app-ui-icon name="chevron-down" [class.rotate-180]="detailsOpen()" />
          </span>
        </button>
      }
      <div class="sync-details py-1.5" id="sync-controls">
        <span role="status" class="sync-state" [class.sync-error]="attention()" [title]="lastSyncTitle()">
          <app-ui-icon [name]="state.icon" [class.animate-spin]="state.icon === 'loader'" />{{ state.text }}
        </span>
        <button class="rounded-lg px-3 py-1 bg-secondary-container text-on-secondary-container disabled:opacity-50" [disabled]="busy() || offline()" (click)="sync.sync()">{{ failed() ? 'Retry Sync' : 'Sync Now' }}</button>
        @if (sync.conflicts().length) {
          <button class="rounded-lg px-3 py-1 bg-surface text-on-surface" (click)="expanded.set(!expanded())">{{ expanded() ? 'Hide Conflicts' : 'Resolve Conflicts' }} ({{ sync.conflicts().length }})</button>
        }
        <span class="account min-w-0 truncate text-xs text-on-surface-variant sm:ml-auto" [title]="account.user()?.email || ''">{{ account.user()?.email }}</span>
        <button class="shrink-0 rounded-lg px-3 py-1 bg-surface text-on-surface" (click)="signOut.emit()">Sign Out</button>
        @if (pending() || attention() || offline()) {
          <p class="w-full text-xs text-on-surface-variant">
            @if (pending()) { Pending · Characters {{ sync.pending() }} · Settings {{ sync.settings.pending() }} }
            @if (offline()) { Sync resumes when you reconnect. }
            @if (sync.lastSuccessfulSync() !== null) { <span class="block">{{ lastSyncTitle() }}</span> }
          </p>
        }
      </div>
      @if (sync.error()) { <p class="pb-2 text-xs text-error wrap-anywhere" role="alert">{{ sync.error() }}</p> }
      @if (sync.settings.error()) { <p class="pb-2 text-xs text-error wrap-anywhere" role="alert">{{ sync.settings.error() }}</p> }
      @if (expanded() && sync.conflicts().length) {
        <p class="mt-3 text-xs">Both versions remain stored until you choose. Reopen an already open sheet or editor after choosing a version.</p>
        @for (record of sync.conflicts(); track record.id) {
          <article class="mt-2 rounded-lg bg-surface p-3 text-on-surface">
            <h2 class="font-semibold">{{ record.sheet.character?.name || 'Character' }}</h2>
            <p class="text-xs mt-1">This device: {{ record.deletedAt ? 'Deleted' : 'Edited' }} · {{ record.updatedAt }}</p>
            <p class="text-xs">Cloud: {{ record.conflict?.deleted ? 'Deleted' : 'Edited' }} · {{ record.conflict?.updatedAt }}</p>
            <div class="flex flex-wrap gap-2 mt-2">
              <button class="rounded-lg px-3 py-1.5 bg-primary text-on-primary disabled:opacity-50" [disabled]="sync.busy()" (click)="sync.resolve(record.id, 'both')">Keep Both</button>
              <button class="rounded-lg px-3 py-1.5 bg-secondary-container text-on-secondary-container disabled:opacity-50" [disabled]="sync.busy()" (click)="sync.resolve(record.id, 'local')">Use This Device</button>
              <button class="rounded-lg px-3 py-1.5 bg-secondary-container text-on-secondary-container disabled:opacity-50" [disabled]="sync.busy()" (click)="sync.resolve(record.id, 'cloud')">Use Cloud</button>
            </div>
          </article>
        }
      }
    </section>
  `,
})
export class SyncStatusComponent implements OnDestroy {
  readonly compact = input(false);
  readonly detailsOpen = signal(false);
  readonly account = inject(AccountService);
  readonly signOut = output<void>();
  readonly sync = inject(CharacterSyncService);
  readonly expanded = inject(CharacterLibraryService).showSyncConflicts;
  readonly offline = signal(typeof navigator !== 'undefined' && navigator.onLine === false);
  readonly busy = computed(() => this.sync.busy() || this.sync.settings.busy());
  readonly pending = computed(() => this.sync.pending() + this.sync.settings.pending());
  readonly failed = computed(() => !!(this.sync.error() || this.sync.settings.error()));
  readonly attention = computed(() => !!this.sync.conflicts().length || this.failed());
  readonly status = computed(() => {
    const conflicts = this.sync.conflicts().length;
    if (conflicts) return { icon: 'info', text: conflicts === 1 ? '1 sync conflict' : conflicts + ' sync conflicts' };
    if (this.offline()) return { icon: 'info', text: this.pending() ? 'Offline · ' + this.pending() + ' pending' : 'Offline · Sync paused' };
    if (this.failed()) return { icon: 'info', text: 'Sync needs attention' };
    if (this.busy()) return { icon: 'loader', text: 'Syncing…' };
    if (this.pending()) return { icon: 'info', text: this.pending() === 1 ? '1 change pending' : this.pending() + ' changes pending' };
    return { icon: this.sync.lastSuccessfulSync() === null ? 'info' : 'circle-check', text: this.lastSyncText() };
  });
  private readonly now = signal(Date.now());
  private readonly clock = setInterval(() => this.now.set(Date.now()), 10_000);
  readonly lastSyncTitle = computed(() => {
    const time = this.sync.lastSuccessfulSync();
    return time === null ? 'No successful sync in this session yet' : `Last successful sync: ${new Date(time).toLocaleString()}`;
  });
  readonly lastSyncText = computed(() => {
    const time = this.sync.lastSuccessfulSync();
    if (time === null) return 'Waiting for first sync';
    const minutes = Math.floor(Math.max(0, this.now() - time) / 60_000);
    return minutes < 1 ? 'Synced just now' : minutes < 60 ? `Synced ${minutes} min ago` : `Synced ${new Date(time).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}`;
  });
  ngOnDestroy() { clearInterval(this.clock); }
}
