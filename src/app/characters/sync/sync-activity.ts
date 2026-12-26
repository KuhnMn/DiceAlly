import { Injectable, computed, signal } from '@angular/core';
import type { CharacterSyncService } from './character-sync.service';

/** Preserve unload protection even while the status component is still downloading. */
@Injectable({ providedIn: 'root' })
export class SyncActivity {
  readonly service = signal<CharacterSyncService | null>(null);
  readonly pending = computed(() => {
    const sync = this.service();
    return !!sync && !!(sync.busy() || sync.pending() || sync.settings.busy() || sync.settings.pending());
  });
}
