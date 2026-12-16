import { generateShareCode } from '../character-share-codes';
import { FirebaseDatabaseClient, FirebaseDatabaseError } from './firebase-database-client';

export type ShareRole = 'copy' | 'view' | 'edit';
export type AccessRole = Exclude<ShareRole, 'copy'>;
export const SHARE_ROLE_LABEL: Record<ShareRole, string> = { copy: 'Import as New', view: 'View Only', edit: 'Can Edit' };
export interface SharedCharacterKey { ownerUid: string; characterId: string; }
export interface CharacterInvitation extends SharedCharacterKey {
  name: string;
  ownerName: string;
  expiresAt: number;
  role: ShareRole;
  copyId: string;
  claimedBy?: string;
}
export interface CharacterGrant {
  role: AccessRole;
  code: string;
  ownerName: string;
  recipientName: string;
}

export class FirebaseCharacterShares {
  constructor(private readonly database: FirebaseDatabaseClient, private readonly uid: string) {}

  async create(characterId: string, name: string, ownerName: string, role: ShareRole): Promise<string> {
    const invitation: CharacterInvitation = {
      ownerUid: this.uid, characterId, name, ownerName, role,
      expiresAt: Date.now() + 24 * 60 * 60 * 1000 - 30_000, copyId: crypto.randomUUID(),
    };
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateShareCode();
      try {
        await this.database.update({
          [`characterInvitations/${code}`]: invitation,
          [`invitationIndex/${this.uid}/${characterId}/${code}`]: true,
        });
        return code;
      } catch (error) {
        if (!(error instanceof FirebaseDatabaseError) || ![401, 403].includes(error.status)) throw error;
        // A code generated on another device may already exist.
        if (!await this.resolve(code).catch(() => null)) throw error;
      }
    }
    throw new Error('Could not reserve a share code. Please try again.');
  }

  async resolve(code: string): Promise<CharacterInvitation | null> {
    return await this.database.read(`characterInvitations/${code}`) as CharacterInvitation | null;
  }

  async accept(code: string, invitation: CharacterInvitation, recipientName: string) {
    const { ownerUid, characterId, claimedBy, role, ownerName } = invitation;
    if (claimedBy === this.uid) return;
    if (role !== 'copy' && await this.grant({ ownerUid, characterId })) {
      throw new Error('You already have access to this character. The owner can change your role in Manage Access.');
    }
    const updates: Record<string, unknown> = {
      [`characterInvitations/${code}`]: { ...invitation, claimedBy: this.uid },
    };
    if (role === 'copy') updates[`copyAccess/${this.uid}/${ownerUid}/${characterId}`] = code;
    else {
      updates[`characterAccess/${ownerUid}/${characterId}/${this.uid}`] = { role, code, ownerName, recipientName };
      updates[`sharedCharacters/${this.uid}/${ownerUid}/${characterId}`] = true;
    }
    try { await this.database.update(updates); }
    catch (error) {
      const current = await this.resolve(code).catch(() => null);
      if (current?.claimedBy !== this.uid || current.copyId !== invitation.copyId) throw error;
    }
  }

  async invitations(characterId: string) {
    const index = await this.database.read(`invitationIndex/${this.uid}/${characterId}`) as Record<string, true> | null;
    const entries = await Promise.all(Object.keys(index ?? {}).map(async code => ({ code, invitation: await this.resolve(code) })));
    return entries.flatMap(({ code, invitation }) => invitation ? [{ code, ...invitation }] : []);
  }

  async finishCopy(code: string, { ownerUid, characterId }: SharedCharacterKey) {
    const pointer = `copyAccess/${this.uid}/${ownerUid}/${characterId}`;
    const response = await this.database.request(pointer, { headers: { 'X-Firebase-ETag': 'true' } });
    const revision = response.headers.get('etag');
    if (revision && await response.json() === code) {
      await this.database.request(pointer, { method: 'DELETE', headers: { 'If-Match': revision } });
    }
  }

  async grants(characterId: string) {
    return (await this.database.read(`characterAccess/${this.uid}/${characterId}`) as Record<string, CharacterGrant> | null) ?? {};
  }

  async grantCounts(): Promise<Record<string, number>> {
    const entries = await this.database.read(`characterAccess/${this.uid}`) as Record<string, Record<string, CharacterGrant>> | null;
    return Object.fromEntries(Object.entries(entries ?? {}).map(([id, grants]) => [id, Object.keys(grants).length]));
  }

  async inbox(): Promise<SharedCharacterKey[]> {
    const entries = await this.database.read(`sharedCharacters/${this.uid}`) as Record<string, Record<string, true>> | null;
    return Object.entries(entries ?? {}).flatMap(([ownerUid, characters]) =>
      Object.keys(characters).map(characterId => ({ ownerUid, characterId })));
  }

  async grant({ ownerUid, characterId }: SharedCharacterKey): Promise<CharacterGrant | null> {
    return await this.database.read(`characterAccess/${ownerUid}/${characterId}/${this.uid}`) as CharacterGrant | null;
  }

  async changeInvitation(code: string, role: ShareRole) {
    const invitation = await this.resolve(code);
    if (!invitation || invitation.ownerUid !== this.uid || invitation.claimedBy) throw new Error('This code is no longer open.');
    await this.database.update({ [`characterInvitations/${code}`]: { ...invitation, role } });
  }

  async revoke(code: string, characterId: string) {
    await this.database.update(this.codeDeletion(code, characterId));
  }

  async changeGrant(characterId: string, recipient: string, role: AccessRole) {
    await this.database.update({ [`characterAccess/${this.uid}/${characterId}/${recipient}/role`]: role });
  }

  async revokeGrant(characterId: string, recipient: string) {
    await this.database.update(this.grantDeletion({ ownerUid: this.uid, characterId }, recipient));
  }

  async leave(key: SharedCharacterKey) {
    await this.database.update(this.grantDeletion(key, this.uid));
  }

  private codeDeletion(code: string, characterId: string) {
    return { [`characterInvitations/${code}`]: null, [`invitationIndex/${this.uid}/${characterId}/${code}`]: null };
  }

  private grantDeletion({ ownerUid, characterId }: SharedCharacterKey, recipient: string) {
    return { [`characterAccess/${ownerUid}/${characterId}/${recipient}`]: null,
      [`sharedCharacters/${recipient}/${ownerUid}/${characterId}`]: null };
  }

  async deletionUpdates(characterId: string): Promise<Record<string, null>> {
    const [codes, grants, legacy] = await Promise.all([
      this.invitations(characterId), this.grants(characterId),
      this.database.read(`users/${this.uid}/shareCodes/${characterId}`),
    ]);
    const updates: Record<string, null> = {};
    for (const { code } of codes) Object.assign(updates, this.codeDeletion(code, characterId));
    for (const recipient of Object.keys(grants)) Object.assign(updates, this.grantDeletion({ ownerUid: this.uid, characterId }, recipient));
    if (typeof legacy === 'string') {
      updates[`characterCodes/${legacy}`] = null;
      updates[`users/${this.uid}/shareCodes/${characterId}`] = null;
    }
    return updates;
  }

  async cleanupExpiredInvitations() {
    const index = await this.database.read(`invitationIndex/${this.uid}`) as Record<string, Record<string, true>> | null;
    const codes = Object.entries(index ?? {}).flatMap(([characterId, entries]) =>
      Object.keys(entries).map(code => ({ code, characterId })));
    const now = Date.now();
    for (let offset = 0; offset < codes.length; offset += 10) {
      const updates: Record<string, null> = {};
      await Promise.all(codes.slice(offset, offset + 10).map(async ({ code, characterId }) => {
        const invitation = await this.resolve(code);
        if (invitation?.ownerUid === this.uid && invitation.characterId === characterId
          && !invitation.claimedBy && invitation.expiresAt <= now) {
          Object.assign(updates, this.codeDeletion(code, characterId));
        }
      }));
      if (Object.keys(updates).length) await this.database.update(updates);
    }
  }

  async cleanupLegacy() {
    for (;;) {
      const shares = await this.database.read('characterShares', {
        orderBy: JSON.stringify('ownerUid'), equalTo: JSON.stringify(this.uid), limitToFirst: '10',
      });
      if (shares === null) return;
      if (typeof shares !== 'object' || Array.isArray(shares)) throw new Error('Legacy share cleanup returned invalid data.');
      const codes = Object.keys(shares);
      if (!codes.length) return;
      if (codes.some(code => !/^[a-f0-9]{24}$/.test(code))) throw new Error('An old share requires administrator cleanup.');
      await this.database.update(Object.fromEntries(codes.map(code => [`characterShares/${code}`, null])));
    }
  }
}
