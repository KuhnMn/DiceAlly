import { Injectable, inject, signal } from '@angular/core';
import { characterDescription } from '../character-description';
import { AccountService } from '../auth/account.service';
import { APP_RUNTIME_CONFIG } from '../app.tokens';
import { ExportedCharacter } from '../models/character.model';
import { normalizeCharacterEditorIdentity } from '../editor/editor-identity';
import { independentCharacter } from './independent-character';
import { AccountCharacterRepository } from './account-character-repository';
import { parseShareCode } from './character-share-codes';
import { CloudCharacter, decodeCloudCharacter, encodeCloudCharacter } from './sync/character-cloud';
import { CharacterSyncService } from './sync/character-sync.service';
import { AccessRole, CharacterGrant, CharacterInvitation, FirebaseCharacterShares, SharedCharacterKey, ShareRole } from './sync/firebase-character-shares';
import { FirebaseDatabaseClient, FirebaseDatabaseError } from './sync/firebase-database-client';

export { parseShareCode } from './character-share-codes';
export interface SharePreview {
  code: string;
  invitation: CharacterInvitation;
}

interface SharedCharacterSummary {
  version: number;
  name: string;
  level: number;
  description: string;
  lastModified: number;
}

@Injectable({ providedIn: 'root' })
export class CharacterSharingService {
  private readonly account = inject(AccountService);
  private readonly config = inject(APP_RUNTIME_CONFIG).firebase;
  private readonly repository = inject(AccountCharacterRepository);
  private readonly sync = inject(CharacterSyncService);
  readonly available = () => !!this.config && this.account.accessible();
  readonly changed = signal(0);
  readonly syncCompleted = this.sync.completed;
  private sharedSummaries?: { uid: string; entries: Map<string, SharedCharacterSummary> };
  private sharedListRequest = 0;

  private session() {
    const user = this.account.user();
    if (!user || !this.account.accessible() || !this.config) throw new Error('Sign in with an approved account to share characters.');
    const active = () => this.account.user()?.uid === user.uid && this.account.accessible();
    const database = new FirebaseDatabaseClient(this.config.databaseURL, () => user.getIdToken(), active);
    return { uid: user.uid, name: user.email ?? user.uid, database, active, shares: new FirebaseCharacterShares(database, user.uid) };
  }

  async create(characterId: string, role: ShareRole) {
    const session = this.session();
    await this.sync.sync();
    if (!session.active()) throw new Error('Account changed. Try again.');
    const record = await this.repository.get(characterId);
    if (!record || record.deletedAt) throw new Error('This character is no longer available.');
    if (record.conflict || record.version !== record.syncedVersion) throw new Error('Sync this character and resolve any conflicts before sharing it.');
    return session.shares.create(characterId, (record.sheet.character?.name || 'Unnamed Character').slice(0, 200), session.name, role);
  }

  async preview(input: string): Promise<SharePreview> {
    const code = parseShareCode(input);
    if (!code) throw new Error('Enter a 16-character share code. Ask the owner for a new code if you have an older one.');
    const session = this.session();
    const invitation = await session.shares.resolve(code).catch(error => {
      if (error instanceof FirebaseDatabaseError && [401, 403].includes(error.status)) return null;
      throw error;
    });
    if (!invitation || invitation.expiresAt <= Date.now() || (invitation.claimedBy && invitation.claimedBy !== session.uid)) {
      throw new Error('This share code is expired, used, or revoked.');
    }
    if (invitation.ownerUid === session.uid) throw new Error('Send this code to another approved DiceAlly account.');
    return { code, invitation };
  }

  async accept({ code, invitation }: SharePreview): Promise<ExportedCharacter | SharedCharacterKey> {
    const session = this.session();
    const current = await this.preview(code);
    if (!session.active()) throw new Error('Account changed. Try again.');
    if (current.invitation.role !== invitation.role || current.invitation.copyId !== invitation.copyId) {
      throw new Error('The invitation changed. Review the code again before accepting.');
    }
    await session.shares.accept(code, current.invitation, session.name);
    const key = { ownerUid: invitation.ownerUid, characterId: invitation.characterId };
    this.changed.update(value => value + 1);
    if (invitation.role !== 'copy') {
      if (!await session.shares.grant(key)) throw new Error('Access to this character was removed.');
      return key;
    }
    const record = await this.readRecord(session.database, key);
    if (!session.active()) throw new Error('Account changed. Try again.');
    return independentCharacter(record.sheet, invitation.copyId);
  }

  invitations(characterId: string) { return this.session().shares.invitations(characterId); }
  finishCopy({ code, invitation }: SharePreview) { return this.session().shares.finishCopy(code, invitation); }
  grants(characterId: string) { return this.session().shares.grants(characterId); }
  async grantCounts() { return this.session().shares.grantCounts(); }
  changeInvitation(code: string, role: ShareRole) { return this.session().shares.changeInvitation(code, role); }
  revoke(code: string, characterId: string) { return this.session().shares.revoke(code, characterId); }
  async changeGrant(characterId: string, recipient: string, role: AccessRole) {
    await this.session().shares.changeGrant(characterId, recipient, role);
    this.changed.update(value => value + 1);
  }
  async revokeGrant(characterId: string, recipient: string) {
    await this.session().shares.revokeGrant(characterId, recipient);
    this.changed.update(value => value + 1);
  }

  async leave(key: SharedCharacterKey) { await this.session().shares.leave(key); }

  async sharedCharacters() {
    const session = this.session();
    const request = ++this.sharedListRequest;
    const previous = this.sharedSummaries?.uid === session.uid ? this.sharedSummaries.entries : undefined;
    const next = new Map<string, SharedCharacterSummary>();
    const keys = await session.shares.inbox();
    const entries = await Promise.all(keys.map(async key => {
      try {
        const status = await this.statusWith(session, key);
        if (!status) return null;
        const cacheKey = this.characterPath(key);
        let summary = previous?.get(cacheKey);
        if (summary?.version !== status.version) {
          const record = await this.readRecord(session.database, key);
          summary = {
            version: record.cloudRevision!,
            name: record.sheet.character?.name || 'Unnamed',
            level: record.sheet.character?.level ?? 1,
            description: characterDescription(record.sheet),
            lastModified: Date.parse(record.updatedAt),
          };
        }
        next.set(cacheKey, summary);
        return { ...key, access: status.access, summary };
      } catch (error) {
        if (isAccessDenied(error)) return null;
        throw error;
      }
    }));
    if (!session.active()) throw new Error('Account changed. Try again.');
    if (request === this.sharedListRequest) this.sharedSummaries = { uid: session.uid, entries: next };
    return entries.filter(entry => entry !== null);
  }

  async open(key: SharedCharacterKey) { return this.openWith(this.session(), key); }

  async sharedStatus(key: SharedCharacterKey) {
    if (!this.available()) throw new Error('Shared status unavailable.');
    const session = this.session();
    const status = await this.statusWith(session, key);
    if (!session.active()) throw new Error('Account changed. Try again.');
    return status && { role: status.access.role, version: status.version };
  }

  private async statusWith(session: ReturnType<CharacterSharingService['session']>, key: SharedCharacterKey) {
    const access = await session.shares.grant(key);
    if (!access || !['view', 'edit'].includes(access.role)) return null;
    const revision = await session.database.read(`${this.characterPath(key)}/meta/revision`).catch(error => {
      if (isAccessDenied(error)) return null;
      throw error;
    });
    return typeof revision === 'number' ? { access, version: revision } : null;
  }

  private async openWith(session: ReturnType<CharacterSharingService['session']>, key: SharedCharacterKey) {
    const access = await session.shares.grant(key);
    if (!access || !['view', 'edit'].includes(access.role)) throw new FirebaseDatabaseError(403);
    const record = await this.readRecord(session.database, key);
    if (!session.active()) throw new Error('Account changed. Try again.');
    return { access, record: { ...record, version: record.cloudRevision! } };
  }

  async save(key: SharedCharacterKey, sheet: ExportedCharacter, version: number): Promise<number> {
    const session = this.session();
    if (sheet.character?.characterUuid !== key.characterId) throw new Error('Character identity changed. Reopen the sheet.');
    const access: CharacterGrant | null = await session.shares.grant(key);
    if (access?.role !== 'edit') throw new Error('You no longer have permission to edit this character.');
    const cloud = await encodeCloudCharacter({ id: key.characterId, sheet: normalizeCharacterEditorIdentity(sheet),
      version, updatedAt: new Date().toISOString() }, version + 1);
    try {
      await session.database.update({ [this.characterPath(key)]: cloud });
    } catch (error) {
      if (!(error instanceof FirebaseDatabaseError) || ![401, 403].includes(error.status)) throw error;
      const latest = await this.openWith(session, key);
      if (latest.access.role === 'edit' && latest.record.cloudHash === cloud.meta.hash) return latest.record.version;
      if (latest.access.role === 'edit' && latest.record.version !== version) {
        throw new Error('A newer shared version was saved. Your draft is still open. Reload the latest version before saving again.');
      }
      throw error;
    }
    this.changed.update(value => value + 1);
    return version + 1;
  }

  private characterPath({ ownerUid, characterId }: SharedCharacterKey) {
    return `users/${encodeURIComponent(ownerUid)}/characters/${encodeURIComponent(characterId)}`;
  }
  private async readRecord(database: FirebaseDatabaseClient, key: SharedCharacterKey) {
    const value = await database.read(this.characterPath(key));
    if (!value) throw new Error('This shared character is no longer available.');
    const record = await decodeCloudCharacter(key.characterId, value as CloudCharacter);
    if (record.deletedAt) throw new Error('This shared character has been deleted.');
    return record;
  }
}

function isAccessDenied(error: unknown): boolean {
  return error instanceof FirebaseDatabaseError && [401, 403].includes(error.status);
}
