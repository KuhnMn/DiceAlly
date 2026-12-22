import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { ref, set, get, update, query, orderByChild, equalTo, limitToFirst } from 'firebase/database';

// Run only against the emulator; no credentials and no production database access.
const environment = await initializeTestEnvironment({
  projectId: 'demo-dice-ally',
  database: { host: '127.0.0.1', port: 9000, rules: readFileSync('firebase/database.rules.json', 'utf8') },
});
try {
  await environment.clearDatabase();
  const presetPath = 'config/defaultSource';
  const preset = { owner: 'demo', repository: 'rules', branch: 'main', directory: 'data' };
  await environment.withSecurityRulesDisabled(async context => {
    await set(ref(context.database(), presetPath), preset);
    await set(ref(context.database(), 'members'), { alice: true, bob: true, carol: true });
  });
  const alice = environment.authenticatedContext('alice').database();
  const bob = environment.authenticatedContext('bob').database();
  const stranger = environment.authenticatedContext('stranger').database();
  const anonymous = environment.unauthenticatedContext().database();
  await assertFails(get(ref(anonymous, presetPath)));
  await assertFails(get(ref(stranger, presetPath)));
  await assertFails(get(ref(alice, 'config')));
  await assertSucceeds(get(ref(alice, presetPath)));
  await assertFails(set(ref(alice, presetPath), null));
  await assertFails(set(ref(alice, presetPath + '/repository'), 'other'));
  const path = 'users/alice/characters/hero';
  const record = { meta: { revision: 1, hash: 'a'.repeat(64), updatedAt: new Date().toISOString(), deleted: false }, body: '{}' };
  await assertFails(get(ref(anonymous, 'members/alice')));
  await assertSucceeds(get(ref(alice, 'members/alice')));
  await assertFails(get(ref(bob, 'members/alice')));
  await assertFails(set(ref(stranger, 'members/stranger'), true));
  await assertFails(set(ref(stranger, 'users/stranger/characters/hero'), record));
  await assertFails(set(ref(bob, path), record));
  await assertSucceeds(set(ref(alice, path), record));
  await assertFails(get(ref(bob, path)));
  await assertFails(get(ref(anonymous, path)));
  await assertSucceeds(get(ref(alice, path)));
  const preference = { value: '["PHB"]', mutationId: '11111111-1111-4111-8111-111111111111' };
  await assertSucceeds(set(ref(alice, 'users/alice/settings/sourceBooks'), preference));
  const sourcePath = 'users/alice/settings/rulesSource';
  await assertSucceeds(set(ref(alice, sourcePath), { ...preference, value: '{"owner":"demo","repository":"rules","branch":"main","directory":"data"}' }));
  await assertFails(get(ref(bob, sourcePath)));
  const linkPath = `users/alice/settings/supplementLinks/${'a'.repeat(64)}`;
  const supplement = { url: 'https://example.org/options.json', profile: 'ua', deleted: false, revision: 1 };
  await assertSucceeds(set(ref(alice, linkPath), supplement));
  await assertFails(get(ref(bob, linkPath)));
  await assertFails(set(ref(bob, linkPath), { ...supplement, revision: 2 }));
  await assertFails(set(ref(alice, linkPath), { ...supplement, revision: 2, document: '{}' }));
  await assertFails(set(ref(alice, linkPath), { ...supplement, revision: 2, url: 'https://example.org/different.json' }));
  await assertFails(set(ref(alice, linkPath), null));
  await assertSucceeds(set(ref(alice, linkPath), { ...supplement, deleted: true, revision: 2 }));
  await assertFails(set(ref(alice, linkPath), supplement));
  await assertSucceeds(set(ref(alice, linkPath), { ...supplement, revision: 3 }));
  await assertFails(get(ref(bob, 'users/alice/settings')));
  await assertFails(set(ref(bob, 'users/alice/settings/sourceBooks'), preference));
  await assertFails(set(ref(stranger, 'users/stranger/settings/sourceBooks'), preference));
  await assertFails(set(ref(alice, 'users/alice/settings/unknown'), preference));
  await assertFails(set(ref(alice, 'users/alice/settings/sourceBooks'), { ...preference, value: 'x'.repeat(32001) }));
  await assertFails(set(ref(alice, 'users/alice/settings/sourceBooks'), { ...preference, extra: 'unexpected' }));
  await assertFails(set(ref(alice, path), record)); // stale revision
  await assertFails(set(ref(alice, path), null)); // deletion must retain a tombstone
  await assertFails(set(ref(alice, path + '/body'), 'changed')); // cannot bypass revision validation
  await assertFails(set(ref(alice, path), { ...record, meta: { ...record.meta, revision: 2, deleted: 'yes' } }));
  await assertFails(set(ref(alice, path), { ...record, meta: { ...record.meta, revision: 2 }, extra: true }));
  await assertFails(set(ref(alice, path), { ...record, meta: { ...record.meta, revision: 2 }, body: 'x'.repeat(8_000_001) }));
  // Retired snapshots can only be queried and removed by their owner; no new bodies can accumulate.
  const legacyPath = `characterShares/${'a'.repeat(24)}`;
  const legacy = { ownerUid: 'alice', characterId: 'hero', createdAt: 1, character: record };
  await environment.withSecurityRulesDisabled(async context => {
    await set(ref(context.database(), legacyPath), legacy);
    await set(ref(context.database(), `characterShares/${'b'.repeat(24)}`), { ...legacy, ownerUid: 'bob' });
  });
  await assertFails(set(ref(alice, `characterShares/${'c'.repeat(24)}`), legacy));
  await assertFails(get(ref(bob, legacyPath)));
  await assertFails(get(ref(alice, 'characterShares')));
  await assertFails(get(query(ref(bob, 'characterShares'), orderByChild('ownerUid'), equalTo('alice'), limitToFirst(10))));
  const oldShares = await assertSucceeds(get(query(ref(alice, 'characterShares'), orderByChild('ownerUid'), equalTo('alice'), limitToFirst(10))));
  if (Object.keys(oldShares.val()).length !== 1) throw new Error('Legacy cleanup exposed another owner.');
  await assertFails(set(ref(bob, legacyPath), null));
  await assertSucceeds(update(ref(alice), { [legacyPath]: null }));

  const carol = environment.authenticatedContext('carol').database();
  const sharedPath = 'users/alice/characters/sharedHero';
  const acl = 'characterAccess/alice/sharedHero';
  const inbox = 'sharedCharacters/bob/alice/sharedHero';
  const viewCode = 'BBBBBBBBBBBBBBBB', copyCode = 'CCCCCCCCCCCCCCCC', expiredCode = 'DDDDDDDDDDDDDDDD';
  const invitation = role => ({ ownerUid: 'alice', characterId: 'sharedHero', ownerName: 'alice', name: 'Hero',
    expiresAt: Date.now() + 3600000, role, copyId: '11111111-1111-4111-8111-111111111111' });
  const putCode = (code, value) => ({ [`characterInvitations/${code}`]: value, [`invitationIndex/alice/sharedHero/${code}`]: true });
  const grant = { role: 'view', code: viewCode, ownerName: 'alice', recipientName: 'bob' };
  const shared = { ...record, body: 'updated', meta: { ...record.meta, revision: 2 } };
  await assertSucceeds(set(ref(alice, sharedPath), record));
  await assertFails(get(ref(bob, sharedPath)));
  await assertFails(set(ref(alice, `characterInvitations/${viewCode}`), invitation('view')));
  await assertFails(update(ref(bob), putCode(viewCode, invitation('view'))));
  await assertFails(update(ref(alice), putCode(expiredCode, { ...invitation('view'), expiresAt: Date.now() - 1 })));
  const view = invitation('view');
  await assertSucceeds(update(ref(alice), putCode(viewCode, view)));
  await assertSucceeds(update(ref(alice), putCode(copyCode, invitation('copy'))));
  await assertFails(get(ref(anonymous, `characterInvitations/${viewCode}`)));
  await assertFails(get(ref(bob, 'characterInvitations')));
  await assertSucceeds(get(ref(bob, `characterInvitations/${viewCode}`)));
  await assertFails(get(ref(bob, sharedPath)));
  await assertFails(set(ref(bob, `${acl}/bob`), grant));
  const acceptView = { [`characterInvitations/${viewCode}`]: { ...view, claimedBy: 'bob' }, [`${acl}/bob`]: grant, [inbox]: true };
  await assertFails(update(ref(bob), { ...acceptView, [`${acl}/bob`]: { ...grant, role: 'edit' } }));
  await assertFails(update(ref(bob), { ...acceptView, [inbox]: null }));
  await assertSucceeds(update(ref(bob), acceptView));
  await assertFails(get(ref(carol, `characterInvitations/${viewCode}`)));
  await assertFails(update(ref(carol), {
    [`characterInvitations/${viewCode}`]: { ...view, claimedBy: 'carol' },
    [`${acl}/carol`]: { ...grant, recipientName: 'carol' },
    'sharedCharacters/carol/alice/sharedHero': true,
  }));
  await assertSucceeds(get(ref(bob, sharedPath)));
  await assertFails(get(ref(bob, 'users/alice/characters')));
  await assertFails(get(ref(bob, 'sharedCharacters/alice')));
  await assertFails(set(ref(bob, sharedPath), shared));
  await assertFails(set(ref(bob, `${acl}/bob/role`), 'edit'));
  await assertSucceeds(set(ref(alice, `${acl}/bob/role`), 'edit'));
  await assertSucceeds(set(ref(bob, sharedPath), shared));
  await assertFails(set(ref(bob, sharedPath), { ...shared, body: 'stale' }));
  const sharedDeleted = { meta: { ...record.meta, revision: 3, deleted: true } };
  await assertFails(set(ref(bob, sharedPath), sharedDeleted));
  await assertSucceeds(set(ref(alice, `${acl}/bob/role`), 'view'));
  await assertFails(set(ref(bob, sharedPath), { ...shared, meta: { ...shared.meta, revision: 3 } }));
  const removeGrant = { [`${acl}/bob`]: null, [inbox]: null };
  await assertFails(set(ref(alice, `${acl}/bob`), null));
  await assertFails(set(ref(bob, `${acl}/bob`), null));
  await assertFails(set(ref(bob, inbox), null));
  await assertFails(update(ref(carol), removeGrant));
  await assertSucceeds(update(ref(bob), removeGrant));
  await assertSucceeds(get(ref(alice, sharedPath)));
  await assertFails(get(ref(bob, sharedPath)));
  await assertFails(update(ref(bob), acceptView));
  const nextViewCode = 'EEEEEEEEEEEEEEEE';
  await assertSucceeds(update(ref(alice), putCode(nextViewCode, view)));
  await assertSucceeds(update(ref(bob), {
    [`characterInvitations/${nextViewCode}`]: { ...view, claimedBy: 'bob' },
    [`${acl}/bob`]: { ...grant, code: nextViewCode }, [inbox]: true,
  }));
  await assertSucceeds(update(ref(alice), removeGrant));
  await assertFails(get(ref(bob, sharedPath)));

  const copy = (await get(ref(carol, `characterInvitations/${copyCode}`))).val();
  const copyPointer = 'copyAccess/carol/alice/sharedHero';
  await assertFails(set(ref(carol, copyPointer), copyCode));
  await assertSucceeds(update(ref(carol), {
    [copyPointer]: copyCode, [`characterInvitations/${copyCode}`]: { ...copy, claimedBy: 'carol' },
  }));
  await assertSucceeds(get(ref(carol, sharedPath)));
  await assertFails(set(ref(carol, sharedPath), { ...shared, meta: { ...shared.meta, revision: 3 } }));
  await assertFails(get(ref(bob, `characterInvitations/${copyCode}`)));
  await assertFails(set(ref(alice, sharedPath), sharedDeleted));
  await assertSucceeds(update(ref(alice), { [sharedPath]: sharedDeleted,
    [`characterInvitations/${viewCode}`]: null, [`invitationIndex/alice/sharedHero/${viewCode}`]: null,
    [`characterInvitations/${copyCode}`]: null, [`invitationIndex/alice/sharedHero/${copyCode}`]: null,
    [`characterInvitations/${nextViewCode}`]: null, [`invitationIndex/alice/sharedHero/${nextViewCode}`]: null,
  }));
  await assertSucceeds(set(ref(alice, sharedPath), { ...record, meta: { ...record.meta, revision: 4 } }));
  await assertFails(get(ref(carol, sharedPath)));

  const next = { ...record, meta: { ...record.meta, revision: 2 } };
  const racing = await Promise.allSettled([set(ref(alice, path), next), set(ref(alice, path), next)]);
  if (racing.filter(result => result.status === 'fulfilled').length !== 1) throw new Error('Concurrent saves did not have exactly one winner.');
  const deleted = { meta: { ...record.meta, revision: 3, deleted: true } };
  await assertFails(set(ref(alice, path), { meta: { ...record.meta, revision: 3 } })); // active records need a body
  await assertFails(set(ref(alice, path), { ...deleted, body: record.body })); // deleted records must remove it
  await assertFails(set(ref(bob, path), deleted));
  await assertSucceeds(set(ref(alice, path), deleted));
  const tombstone = (await assertSucceeds(get(ref(alice, path)))).val();
  if ('body' in tombstone || tombstone.meta.deleted !== true) throw new Error('Deletion retained the character definition.');
  await assertFails(set(ref(alice, path), deleted)); // tombstones retain revision protection
  await assertFails(set(ref(alice, path + '/body'), record.body));
  await assertFails(set(ref(alice, path), { meta: { ...record.meta, revision: 4 } }));
  await assertSucceeds(set(ref(alice, path), { ...record, meta: { ...record.meta, revision: 4 } })); // explicit conflict recovery
  await environment.withSecurityRulesDisabled(async context => {
    await set(ref(context.database(), 'members/alice'), false);
  });
  await assertFails(get(ref(alice, path)));
  console.log('Database rules passed: membership, ownership, revisions, concurrency, size/schema validation and revocation.');
} finally { await environment.cleanup(); }
