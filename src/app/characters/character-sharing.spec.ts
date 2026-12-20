import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { vi } from 'vitest';
import { emptyBasicCharacter } from '../editor/basic-info';
import { AccountService } from '../auth/account.service';
import { APP_RUNTIME_CONFIG } from '../app.tokens';
import { AccountCharacterRepository } from './account-character-repository';
import { CharacterRecord } from './character-repository';
import { CharacterSharingService, parseShareCode } from './character-sharing.service';
import { independentCharacter } from './independent-character';
import { CharacterSyncService } from './sync/character-sync.service';
import { encodeCloudCharacter } from './sync/character-cloud';
import { FirebaseCharacterShares } from './sync/firebase-character-shares';
import { FirebaseDatabaseClient } from './sync/firebase-database-client';

describe('One-time character sharing', () => {
  afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

  async function setup() {
    const sheet = emptyBasicCharacter(), id = sheet.character!.characterUuid!;
    sheet.notes = [{ id: 1, title: 'Notes', body: 'Keep me' }];
    const local: CharacterRecord = { id, sheet, version: 1, syncedVersion: 1, updatedAt: new Date().toISOString() };
    const database = new Map<string, unknown>([[`users/alice/characters/${id}`, await encodeCloudCharacter(local, 1)]]);
    const user = signal<{ uid: string; getIdToken: () => Promise<string> } | null>({ uid: 'alice', getIdToken: async () => 'alice-token' });
    const account = { user, accessible: () => user() !== null };
    const sync = { sync: vi.fn(async () => {}) };
    const fetcher = vi.fn(async (input: string, init?: RequestInit) => {
      const url = new URL(input), path = decodeURIComponent(url.pathname.slice(1, -5));
      if (init?.method === 'PATCH') {
        const changes = JSON.parse(init.body as string) as Record<string, unknown>;
        for (const [key, value] of Object.entries(changes)) {
          if (value === null) database.delete(key); else database.set(key, value);
        }
        return new Response(null, { status: 204 });
      }
      if (path === 'characterShares') {
        const owner = JSON.parse(url.searchParams.get('equalTo')!);
        const shares = [...database].filter(([key, value]) => key.startsWith('characterShares/') && (value as { ownerUid: string }).ownerUid === owner)
          .slice(0, 10).map(([key, value]) => [key.split('/')[1], value]);
        return new Response(JSON.stringify(shares.length ? Object.fromEntries(shares) : null));
      }
      if (path.endsWith('/meta/revision')) {
        const character = database.get(path.slice(0, -'/meta/revision'.length)) as { meta: { revision: number } } | undefined;
        return new Response(JSON.stringify(character?.meta.revision ?? null));
      }
      return new Response(JSON.stringify(database.get(path) ?? null));
    });
    vi.stubGlobal('fetch', fetcher);
    TestBed.configureTestingModule({ providers: [
      { provide: AccountService, useValue: account },
      { provide: APP_RUNTIME_CONFIG, useValue: { firebase: { databaseURL: 'https://database.example.test' } } },
      { provide: AccountCharacterRepository, useValue: { get: async () => local } },
      { provide: CharacterSyncService, useValue: sync },
    ] });
    const client = new FirebaseDatabaseClient('https://database.example.test', () => Promise.resolve('alice-token'), () => user()?.uid === 'alice');
    return { sheet, id, local, database, account, sync, fetcher, client, service: TestBed.inject(CharacterSharingService) };
  }

  it('normalizes 16-character codes and rejects retired or ambiguous codes', () => {
    expect(parseShareCode(' k7mp-4r2a bcde-fghj ')).toBe('K7MP4R2ABCDEFGHJ');
    expect(parseShareCode('K7M-P4R')).toBeNull();
    expect(parseShareCode('O0I1-4R2A-BCDE-FGHJ')).toBeNull();
  });

  it('keeps independently imported copies separate from their source', () => {
    const sheet = emptyBasicCharacter();
    sheet.notes = [{ id: 1, title: 'Notes', body: 'Keep me' }];
    const first = independentCharacter(sheet), second = independentCharacter(sheet);
    expect(first.character!.characterUuid).not.toBe(second.character!.characterUuid);
    first.notes![0].body = 'Changed';
    expect(sheet.notes![0].body).toBe('Keep me');
    expect(second.notes![0].body).toBe('Keep me');
  });

  it('creates several codes with separate roles and keeps the original character in one place', async () => {
    const f = await setup();
    const view = await f.service.create(f.id, 'view');
    const edit = await f.service.create(f.id, 'edit');
    expect(view).not.toBe(edit);
    expect(f.database.get(`characterInvitations/${view}`)).toMatchObject({ role: 'view', ownerUid: 'alice', characterId: f.id });
    expect(f.database.get(`characterInvitations/${edit}`)).toMatchObject({ role: 'edit' });
    expect([...f.database.keys()].filter(key => key.includes('/characters/'))).toHaveLength(1);
    await f.service.changeInvitation(view, 'copy');
    await f.service.revoke(edit, f.id);
    expect(f.database.get(`characterInvitations/${view}`)).toMatchObject({ role: 'copy' });
    expect(f.database.has(`characterInvitations/${edit}`)).toBe(false);
  });

  it('binds access to the accepting account and returns the original identity', async () => {
    const f = await setup(), code = await f.service.create(f.id, 'view');
    f.account.user.set({ uid: 'bob', getIdToken: async () => 'bob-token' });
    const preview = await f.service.preview(code);
    expect(await f.service.accept(preview)).toEqual({ ownerUid: 'alice', characterId: f.id });
    expect(f.database.get(`characterAccess/alice/${f.id}/bob`)).toMatchObject({ role: 'view' });
    expect(f.database.get(`sharedCharacters/bob/alice/${f.id}`)).toBe(true);
    expect(f.database.get(`characterInvitations/${code}`)).toMatchObject({ claimedBy: 'bob' });
  });

  it('reuses unchanged card summaries while checking access and picks up newer revisions', async () => {
    const f = await setup(), code = await f.service.create(f.id, 'view');
    f.account.user.set({ uid: 'bob', getIdToken: async () => 'bob-token' });
    await f.service.accept(await f.service.preview(code));
    f.database.set('sharedCharacters/bob', { alice: { [f.id]: true } });
    const path = `users/alice/characters/${f.id}`;
    const grantPath = `characterAccess/alice/${f.id}/bob`;
    const bodyReads = () => f.fetcher.mock.calls.filter(([url]) => new URL(url).pathname === `/${path}.json`).length;
    expect(await f.service.sharedCharacters()).toMatchObject([{ access: { role: 'view' }, summary: { version: 1 } }]);
    expect(bodyReads()).toBe(1);

    f.database.set(grantPath, { role: 'edit' });
    expect(await f.service.sharedCharacters()).toMatchObject([{ access: { role: 'edit' }, summary: { version: 1 } }]);
    expect(bodyReads()).toBe(1);

    f.sheet.character!.name = 'Renamed';
    f.database.set(path, await encodeCloudCharacter(f.local, 2));
    expect(await f.service.sharedCharacters()).toMatchObject([{ summary: { name: 'Renamed', version: 2 } }]);
    expect(bodyReads()).toBe(2);

    f.database.delete(grantPath);
    expect(await f.service.sharedCharacters()).toEqual([]);
    expect(bodyReads()).toBe(2);
  });

  it('uses the same independent copy ID when an accepted import is retried', async () => {
    const f = await setup(), code = await f.service.create(f.id, 'copy');
    f.account.user.set({ uid: 'bob', getIdToken: async () => 'bob-token' });
    const preview = await f.service.preview(code);
    const first = await f.service.accept(preview);
    expect(first).toHaveProperty('character.characterUuid', preview.invitation.copyId);
    expect(preview.invitation.copyId).not.toBe(f.id);
    expect(await f.service.accept(preview)).toEqual(first);
  });

  it('saves edits at the owner path and rejects stale revisions without overwriting them', async () => {
    const f = await setup(), code = await f.service.create(f.id, 'edit');
    f.account.user.set({ uid: 'bob', getIdToken: async () => 'bob-token' });
    await f.service.accept(await f.service.preview(code));
    const key = { ownerUid: 'alice', characterId: f.id };
    const { record } = await f.service.open(key);
    record.sheet.character!.name = 'Shared update';
    expect(await f.service.save(key, record.sheet, record.version)).toBe(2);
    const current = await f.service.open(key);
    expect(current.record.sheet.character!.name).toBe('Shared update');
    expect(f.database.has(`users/bob/characters/${f.id}`)).toBe(false);
    f.fetcher.mockImplementationOnce(async () => new Response(JSON.stringify({ role: 'edit' })));
    f.fetcher.mockImplementationOnce(async () => new Response('Permission denied', { status: 403 }));
    record.sheet.character!.name = 'Stale draft';
    await expect(f.service.save(key, record.sheet, 1)).rejects.toThrow('newer shared version');
    expect((await f.service.open(key)).record.sheet.character!.name).toBe('Shared update');
  });

  it('cleans up old snapshots in batches without deleting another owner’s snapshots or any original characters', async () => {
    const f = await setup();
    for (let i = 0; i < 12; i++) f.database.set(`characterShares/${i.toString(16).padStart(24, '0')}`, { ownerUid: 'alice', character: 'old snapshot' });
    f.database.set(`characterShares/${'f'.repeat(24)}`, { ownerUid: 'bob', character: 'other snapshot' });
    await new FirebaseCharacterShares(f.client, 'alice').cleanupLegacy();
    expect([...f.database.keys()].filter(key => key.startsWith('characterShares/'))).toEqual([`characterShares/${'f'.repeat(24)}`]);
    expect(f.database.has(`users/alice/characters/${f.id}`)).toBe(true);
  });

  it('removes only the owner’s expired invitations and their index entries', async () => {
    const f = await setup();
    const expired = await f.service.create(f.id, 'view');
    const claimed = await f.service.create(f.id, 'edit');
    const open = await f.service.create(f.id, 'copy');
    const otherOwner = 'BBBBBBBBBBBBBBBB';
    const invitationPath = (code: string) => `characterInvitations/${code}`;
    const indexPath = (code: string) => `invitationIndex/alice/${f.id}/${code}`;
    const expiration = { expiresAt: Date.now() - 1 };
    const original = f.database.get(invitationPath(expired)) as object;
    f.database.set(invitationPath(expired), { ...original, ...expiration });
    f.database.set(invitationPath(claimed), { ...original, ...expiration, claimedBy: 'bob' });
    f.database.set(invitationPath(otherOwner), { ...original, ...expiration, ownerUid: 'bob' });
    f.database.set(`invitationIndex/alice`, {
      [f.id]: { [expired]: true, [claimed]: true, [open]: true, [otherOwner]: true },
    });

    await new FirebaseCharacterShares(f.client, 'alice').cleanupExpiredInvitations();

    expect(f.database.has(invitationPath(expired))).toBe(false);
    expect(f.database.has(indexPath(expired))).toBe(false);
    expect(f.database.has(invitationPath(claimed))).toBe(false);
    expect(f.database.has(indexPath(claimed))).toBe(false);
    expect([open, otherOwner].every(code => f.database.has(invitationPath(code)))).toBe(true);
  });

  it('prevents publishing unsynced changes and conflicts', async () => {
    const f = await setup();
    f.local.syncedVersion = undefined;
    await expect(f.service.create(f.id, 'view')).rejects.toThrow('Sync this character');
    f.local.syncedVersion = 1;
    f.local.conflict = { revision: 2, hash: 'a'.repeat(64), updatedAt: f.local.updatedAt, deleted: false, sheet: f.sheet };
    await expect(f.service.create(f.id, 'edit')).rejects.toThrow('resolve any conflicts');
  });

  it('keeps already accepted access bound to the first recipient', async () => {
    const f = await setup(), code = await f.service.create(f.id, 'view');
    f.account.user.set({ uid: 'bob', getIdToken: async () => 'bob-token' });
    await f.service.accept(await f.service.preview(code));
    f.account.user.set({ uid: 'carol', getIdToken: async () => 'carol-token' });
    await expect(f.service.preview(code)).rejects.toThrow('expired, used, or revoked');
  });

  it('rejects a response after the account changes', async () => {
    const f = await setup(), code = await f.service.create(f.id, 'view');
    f.fetcher.mockImplementationOnce(async () => {
      f.account.user.set({ uid: 'bob', getIdToken: async () => 'bob-token' });
      return new Response('null');
    });
    await expect(f.service.preview(code)).rejects.toThrow('Account changed');
  });
});
