import type { ContentRecord } from '../content/content.model';
import { spellRecordClasses } from '../content/spell-adapter';
import type { SourceBookFilterService } from './source-book-filter.service';

export const WIZARD_KINDS = [
  'class', 'subclass', 'classFeature', 'subclassFeature', 'feat', 'optionalfeature', 'species', 'background', 'spell',
] as const;

/** Imported records are immutable within a revision. Build the secondary index only after loading. */
export class WizardCatalog extends Map<string, ContentRecord> {
  private groups?: Map<string, ContentRecord[]>;
  private memberships = new WeakMap<ContentRecord, ReturnType<typeof spellRecordClasses>>();

  override set(key: string, value: ContentRecord) {
    this.groups = undefined;
    return super.set(key, value);
  }

  override delete(key: string) {
    this.groups = undefined;
    return super.delete(key);
  }

  override clear() {
    this.groups = undefined;
    super.clear();
  }

  ofKind(kind: string): readonly ContentRecord[] {
    if (!this.groups) {
      this.groups = new Map();
      for (const record of this.values()) {
        const group = this.groups.get(record.kind);
        if (group) group.push(record);
        else this.groups.set(record.kind, [record]);
      }
    }
    return this.groups.get(kind) ?? [];
  }

  spellLists(books: SourceBookFilterService) {
    const names = new Set<string>();
    for (const record of this.ofKind('spell')) {
      if (!books.allowsRecord(record)) continue;
      let entries = this.memberships.get(record);
      if (!entries) {
        entries = spellRecordClasses(record);
        this.memberships.set(record, entries);
      }
      for (const entry of entries) {
        if (books.allows(entry.source ?? record.publication)) names.add(entry.name);
      }
    }
    return [...names].sort();
  }
}

export function recordsOfKind(records: ReadonlyMap<string, ContentRecord>, kind: string): readonly ContentRecord[] {
  return records instanceof WizardCatalog ? records.ofKind(kind) : [...records.values()].filter(r => r.kind === kind);
}
