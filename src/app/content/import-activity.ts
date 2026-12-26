import { InjectionToken, signal, WritableSignal } from '@angular/core';

/** Keep import progress visible across routes without booting the importer on every page. */
export const IMPORT_BUSY = new InjectionToken<WritableSignal<boolean>>('Import in progress', {
  providedIn: 'root', factory: () => signal(false),
});
