import { Injectable, Injector, inject, signal } from '@angular/core';
import { CharacterLibraryService } from './character-library.service';
import { CharacterStore } from '../stores/character.store';
import { UnsavedChangesGuard } from '../guards/unsaved-changes.guard';
import { CharacterSharingService } from './character-sharing.service';
import type { SharedCharacterKey } from './sync/firebase-character-shares';
import type { CharacterRecord } from './character-repository';
import type { ExportedCharacter } from '../models/character.model';

/** Connect a loaded character to the viewer's existing save/rest workflow. */
@Injectable({ providedIn: 'root' })
export class CharacterSessionService {
  readonly loadedVersion = signal(0);
  private readonly library = inject(CharacterLibraryService);
  private readonly store = inject(CharacterStore);
  private readonly guard = inject(UnsavedChangesGuard);
  private readonly injector = inject(Injector);
  private generation = 0;

  async open(id: string) {
    const record = await this.library.get(id);
    if (!record) throw new Error('Character not found.');
    this.load(record, (sheet, version) => this.library.save(sheet, version));
  }

  async openShared(key: SharedCharacterKey) {
    const sharing = this.injector.get(CharacterSharingService);
    const { record, access } = await sharing.open(key);
    this.load(record, access.role === 'edit' ? (sheet, version) => sharing.save(key, sheet, version) : undefined);
    this.store.sharedCharacter.set({ ...key, role: access.role });
  }

  private load(record: CharacterRecord, persist?: (sheet: ExportedCharacter, version: number) => Promise<number>) {
    const id = record.id;
    const generation = ++this.generation;
    const sheet = structuredClone(record.sheet);
    if (sheet.character && sheet.character.currentHp == null) {
      sheet.character.currentHp = sheet.character.maxHpOverride ?? sheet.character.maxHp ?? 0;
    }
    let version = record.version;
    this.loadedVersion.set(version);
    this.store.clearNativeContext();
    this.store.nativeCharacterId.set(id);
    this.store.setCharacter(sheet);
    let pending = Promise.resolve();
    if (persist) this.store.nativeSave = current => {
      if (current.character?.characterUuid !== id) return Promise.reject(new Error('The loaded character changed. Reopen the sheet.'));
      const snapshot = structuredClone(current);
      const save = pending.then(async () => {
        version = await persist(snapshot, version);
        if (generation === this.generation) this.loadedVersion.set(version);
      });
      pending = save.catch(() => undefined);
      return save;
    };
    this.guard.setLastSavedState(sheet);
  }
}
