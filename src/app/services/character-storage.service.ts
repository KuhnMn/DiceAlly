import { Injectable, inject, PLATFORM_ID } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { ExportedCharacter } from '../models/character.model';
import { portableCharacter } from '../characters/portable-character';

export interface SavedCharacterMetadata {
  characterId: string;
  name: string;
  level: number;
  description?: string;
  lastModified: number;
}

export interface StorageError {
  code: 'QUOTA_EXCEEDED' | 'IMPORT_CONFLICT' | 'NOT_FOUND' | 'INVALID_FORMAT' | 'UNKNOWN';
  message: string;
}

/** Read-only migration source for pre-IndexedDB viewer backups. */
@Injectable({
  providedIn: 'root',
})
export class CharacterStorageService {
  private readonly STORAGE_KEY_PREFIX = 'ally_character_';
  private readonly STORAGE_METADATA_KEY = 'ally_character_metadata';
  private platformId = inject(PLATFORM_ID);

  private get isBrowser(): boolean {
    return isPlatformBrowser(this.platformId);
  }

  /**
   * Load a character by ID
   */
  loadCharacter(characterId: string): ExportedCharacter | null {
    if (!this.isBrowser) {
      return null;
    }

    try {
      const storageKey = `${this.STORAGE_KEY_PREFIX}${characterId}`;
      const data = localStorage.getItem(storageKey);

      if (!data) {
        return null;
      }

      return portableCharacter(JSON.parse(data) as ExportedCharacter);
    } catch (error) {
      console.error(`Failed to load character ${characterId}:`, error);
      return null;
    }
  }

  /**
   * Get all saved characters metadata (name, level, last modified)
   */
  listCharacters(): SavedCharacterMetadata[] {
    if (!this.isBrowser) {
      return [];
    }

    try {
      const metadata = localStorage.getItem(this.STORAGE_METADATA_KEY);
      if (!metadata) {
        return [];
      }

      const metadataMap = JSON.parse(metadata) as Record<string, SavedCharacterMetadata>;
      return Object.values(metadataMap).sort((a, b) => b.lastModified - a.lastModified);
    } catch (error) {
      console.error('Failed to list characters:', error);
      return [];
    }
  }
}
