import { previewDawn, validDawn } from '../services/dawn-recovery';
import 'fake-indexeddb/auto';
import { TestBed } from '@angular/core/testing';
import { createInventoryEntry } from './item-selection';
import { prepareItemCharges } from '../content/item-charges';
import { ADAPTER_VERSION, ContentRecord, DEFAULT_CONTENT_SOURCE, ImportRevision, entityKey, sourceIdentity } from '../content/content.model';
import { RestService } from '../services/rest.service';
import { emptyBasicCharacter } from './basic-info';
import { IndexedDbCharacterRepository } from '../characters/indexeddb-character-repository';
import { refreshCharacterDescriptions } from './refresh-character-content';
import { encodeCloudCharacter, decodeCloudCharacter } from '../characters/sync/character-cloud';

const revision: ImportRevision = { id: 'charge-revision', namespace: 'development-local', source: DEFAULT_CONTENT_SOURCE,
  sourceIdentity: sourceIdentity(DEFAULT_CONTENT_SOURCE), commit: 'a'.repeat(40), adapterVersion: ADAPTER_VERSION, status: 'ready',
  createdAt: new Date().toISOString(), files: [], diagnostics: [], metrics: { bytes: 0, mappedBytes: 0, records: 1, elapsedMs: 0 } };
function chargeItem(charges: number | string = 7): ContentRecord {
  const data = { name: 'Wand of Magic Missiles', source: 'XDMG', charges, recharge: 'dawn', rechargeAmount: '{@dice 1d6 + 1}', entries: ['Wand description'] };
  return { kind: 'item', key: entityKey('item', data), name: data.name, publication: data.source, data, links: [], file: 'items.json' };
}

describe('Preconfigured item charges', () => {
  it('adds independent full trackers and keeps dawn recovery manual across both rest types', async () => {
    const record = chargeItem();
    const cache = { get: async () => undefined };
    const first = await createInventoryEntry(cache, record, revision);
    const second = await createInventoryEntry(cache, record, revision);
    expect(first.uses).toEqual([{ itemPool: 'charges', tag: 'Charges', total: { kind: 'fixed', value: 7 }, used: 0, freeUsesRegainCondition: 'ON_DAWN', userAdded: false }]);
    first.uses![0].used = 4;
    const sheet = emptyBasicCharacter(); sheet.inventory = [first, second];
    const rest = TestBed.inject(RestService);
    rest.performShortRest(sheet); rest.performLongRest(sheet);
    expect(first.uses![0].used).toBe(4);
    expect(second.uses![0].used).toBe(0);
    expect(first.editorId).not.toBe(second.editorId);
    expect(first.entity?.item).toMatchObject({ charges: 7, recharge: 'dawn', rechargeAmount: '{@dice 1d6 + 1}' });
  });

  it('does not invent a numeric maximum or guess full recovery for partial/rolled recharge', async () => {
    const symbolic = await createInventoryEntry({ get: async () => undefined }, chargeItem('1d6 + 1'), revision);
    expect(symbolic.uses).toEqual([]);
    expect(prepareItemCharges(symbolic.entity!.item)?.maximumCharges).toBe('1d6 + 1');
    expect(prepareItemCharges({ charges: 7, recharge: 'restShort', rechargeAmount: 1 })?.trackerRecoveryCondition).toBe('MANUAL');
    expect(prepareItemCharges({ charges: 7, recharge: 'restLong', rechargeAmount: '{@dice 1d6 + 1}' })?.trackerRecoveryCondition).toBe('MANUAL');
    expect(prepareItemCharges({ charges: 7, recharge: 'restLong' })?.trackerRecoveryCondition).toBe('MANUAL');
    expect(prepareItemCharges({ charges: 7, recharge: 'restLong', rechargeAmount: 7 })?.trackerRecoveryCondition).toBe('LONG_REST');
    expect(prepareItemCharges({ charges: 7, recharge: 'restShort', rechargeAmount: 7 })?.trackerRecoveryCondition).toBe('SHORT_REST');
  });

  it('persists charges and refreshes only definitions, preserving spent charges and manual edits', async () => {
    const record = chargeItem(), cache = { get: async (_revision: string, key: string) => key === record.key ? record : undefined };
    const sheet = emptyBasicCharacter(); const item = await createInventoryEntry(cache, record, revision); sheet.inventory = [item];
    item.uses![0].used = 3; item.uses![0].total = { kind: 'fixed', value: 9 }; item.uses![0].freeUsesRegainCondition = 'SHORT_REST_ONE';
    const refreshed = await refreshCharacterDescriptions(sheet, cache, revision);
    expect(refreshed.sheet.inventory![0].uses).toEqual(item.uses);
    const repository = new IndexedDbCharacterRepository(`charge-state-${crypto.randomUUID()}`);
    await repository.save(refreshed.sheet, 0);
    const saved = (await repository.get(sheet.character!.characterUuid!))!;
    const cloud = await encodeCloudCharacter(saved, 1);
    expect((await decodeCloudCharacter(saved.id, cloud)).sheet.inventory![0].uses).toEqual(item.uses);
    item.uses = [];
    expect((await refreshCharacterDescriptions(sheet, cache, revision)).sheet.inventory![0].uses).toEqual([]);
  });
});

describe('Pass Dawn', () => {
  it('caps an excess roll and fully restores a cleared reminder only at dawn', async () => {
    const sheet = emptyBasicCharacter();
    const wand = await createInventoryEntry({ get: async () => undefined }, chargeItem(), revision);
    const copy = structuredClone(wand);
    sheet.inventory = [wand, copy];
    wand.uses![0].used = 2;
    copy.uses![0].used = 3;
    copy.uses![0].dawnRecoveryText = '  ';
    const rest = TestBed.inject(RestService);
    const preview = previewDawn(sheet);
    rest.performLongRest(sheet, preview);
    expect(copy.uses![0].used).toBe(3);
    preview.enabled = true;
    preview.rows[0].amount = 5;
    expect(validDawn(preview)).toBe(true);
    rest.performLongRest(sheet, preview);
    expect(wand.uses![0].used).toBe(0);
    expect(copy.uses![0].used).toBe(0);
  });

  it('only recovers confirmed amounts and reports actual changes independently of rest length', async () => {
    const sheet = emptyBasicCharacter();
    const wand = await createInventoryEntry({ get: async () => undefined }, chargeItem(), revision);
    sheet.inventory = [wand];
    wand.uses![0].used = 6;
    expect(previewDawn(sheet).rows[0]).toMatchObject({ formula: '1d6 + 1', amount: null });
    wand.uses![0].dawnRecoveryText = 'Roll at sunrise';
    sheet.spells = [{ name: 'Light', uses: [
      { total: { kind: 'fixed', value: 1 }, used: 1, freeUsesRegainCondition: 'ON_DAWN' },
      { total: { kind: 'fixed', value: 1 }, used: 1, freeUsesRegainCondition: 'MANUAL' },
    ] }];
    const rest = TestBed.inject(RestService);
    const preview = previewDawn(sheet);
    expect(preview.enabled).toBe(false);
    expect(preview.rows[0]).toMatchObject({ maximum: 6, formula: 'Roll at sunrise', amount: null });
    rest.performLongRest(sheet, preview);
    expect(wand.uses![0].used).toBe(6);
    preview.enabled = true;
    expect(preview.rows[1].amount).toBe(1);
    for (const invalid of [null, 1.5, Number.MAX_SAFE_INTEGER + 1, -1]) {
      preview.rows[0].amount = invalid;
      expect(validDawn(preview)).toBe(false);
    }
    preview.rows[0].amount = 4;
    rest.performShortRest(sheet, preview);
    expect(wand.uses![0].used).toBe(2);
    expect(sheet.spells[0].uses!.map(use => use.used)).toEqual([0, 1]);
    expect(rest.report()?.changes).toContain('Wand of Magic Missiles (Charges) uses: 4 restored');
  });
});
