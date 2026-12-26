import { itemSpellChoice, linkItemSpell, setSpellTracker, unlinkItemSpell } from './item-spell-choice';
import { itemSpells, spendItemCast } from '../sheet/item-spells';
import { ContentReferenceIndex, linkContent } from '../content/content-linker';
import 'fake-indexeddb/auto';
import { ContentRecord, ADAPTER_VERSION, DEFAULT_CONTENT_SOURCE, ImportRevision, entityKey, sourceIdentity } from '../content/content.model';
import { IndexedDbContentCache } from '../content/content-cache';
import { CONTENT_SCHEMA_ID } from '../content/generated/schema-version';
import { IndexedDbCharacterRepository } from '../characters/indexeddb-character-repository';
import { createInventoryEntry } from './item-selection';
import { emptyBasicCharacter } from './basic-info';
import { prepareItemAttachedSpells } from './item-attached-spells';
import { attachedSpells, visitAttachedSpells } from '../content/attached-spells';
import { refreshCharacterDescriptions } from './refresh-character-content';

function fixture() {
  const spell: ContentRecord = { kind: 'spell', key: entityKey('spell', { name: 'Light', source: 'XPHB' }), name: 'Light', publication: 'XPHB', file: 'test.json', links: [],
    data: { name: 'Light', source: 'XPHB', level: 0, school: 'V', time: [{ number: 1, unit: 'action' }], components: { v: true },
      range: { type: 'point', distance: { type: 'touch' } }, duration: [{ type: 'timed', duration: { type: 'hour', amount: 1 } }], entries: ['Saved spell description'] } };
  const item: ContentRecord = { kind: 'item', key: entityKey('item', { name: 'Test Wand', source: 'TEST' }), name: 'Test Wand', publication: 'TEST', file: 'test.json',
    links: [], data: { name: 'Test Wand', source: 'TEST', reqAttune: 'by a spellcaster', entries: ['Wand description'],
      attachedSpells: { daily: { '2e': ['Light'] }, charges: { '3': ['Light'] }, will: ['Light'], ritual: ['Light'],
        ability: { choose: ['int', 'cha'] }, resourceName: 'Focus' } } };
  visitAttachedSpells(attachedSpells(item)!, (_uid, path) => item.links.push({ role: 'spell-grant', target: spell.key, path }));
  const revision: ImportRevision = { id: crypto.randomUUID(), namespace: 'equipment-details-tests', source: DEFAULT_CONTENT_SOURCE,
    sourceIdentity: sourceIdentity(DEFAULT_CONTENT_SOURCE), commit: 'a'.repeat(40), adapterVersion: ADAPTER_VERSION, schemaSnapshot: CONTENT_SCHEMA_ID,
    status: 'staging', createdAt: new Date().toISOString(), files: [], diagnostics: [], metrics: { bytes: 0, records: 2, mappedBytes: 0, elapsedMs: 0 } };
  return { item, spell, revision };
}

describe('Attached equipment spell snapshots', () => {
  it('keeps a personal spell across refresh and spends only the selected item charge', async () => {
    const { item, spell, revision } = fixture();
    item.links = [];
    item.data = { name: item.name, source: item.publication, charges: 3, spellScrollLevel: 0 };
    const cache = new IndexedDbContentCache();
    await cache.stage(revision);
    try {
      await cache.put(revision.id, [item, spell]);
      const entry = await createInventoryEntry(cache, item, revision);
      expect(entry.entity?.item.spellScrollLevel).toBe(0);
      entry.isEquipped = true;
      const sheet = emptyBasicCharacter();
      sheet.inventory = [entry];
      const light = itemSpellChoice(spell, entry.uses![0]);
      linkItemSpell(entry, light);
      const other = itemSpellChoice({ ...spell, name: 'Glow', data: { ...spell.data, name: 'Glow' } });
      linkItemSpell(entry, other);
      linkItemSpell(entry, light);
      const refreshed = (await refreshCharacterDescriptions(sheet, cache, revision)).sheet;
      expect(itemSpells(refreshed).map(s => s.name)).toEqual(['Light', 'Glow']);
      const [grant] = itemSpells(refreshed);
      expect(grant.name).toBe('Light');
      expect(spendItemCast(refreshed, grant, grant.itemGrant!.casts[0], 0)?.inventory![0].uses![0].used).toBe(1);
      const counter = { tag: 'Focus', total: { kind: 'fixed' as const, value: 2 }, used: 1 };
      entry.uses!.push(counter);
      setSpellTracker(light, counter);
      setSpellTracker(other, counter);
      counter.tag = 'Renamed';
      entry.uses!.reverse();
      const [first, second] = itemSpells(sheet);
      const spent = spendItemCast(sheet, first, first.itemGrant!.casts[0], 0)!;
      expect(spent.inventory![0].uses!.map(use => use.used)).toEqual([2, 0]);
      expect(spendItemCast(spent, second, second.itemGrant!.casts[0], 0)).toBeUndefined();
      entry.uses!.shift();
      expect(spendItemCast(sheet, first, first.itemGrant!.casts[0], 0)).toBeUndefined();
      unlinkItemSpell(entry, other);
      setSpellTracker(light);
      expect(itemSpells(sheet).map(s => s.itemGrant?.casts)).toEqual([[{ mode: 'manual', cost: 0, level: 0 }]]);
      unlinkItemSpell(entry, light);
      expect(itemSpells(sheet)).toEqual([]);
    } finally { await cache.discard(revision.id); }
  });

  it('resolves the exact linked publication, deduplicates descriptions and retains usage alternatives offline', async () => {
    const { item, spell, revision } = fixture();
    const cache = new IndexedDbContentCache(); await cache.stage(revision); await cache.put(revision.id, [item, spell]);
    try {
      const entry = await createInventoryEntry(cache, item, revision);
      expect(entry.entity?.attachedSpells).toHaveLength(1);
      expect(entry.entity?.attachedSpells![0]).toMatchObject({ name: 'Light', source: 'XPHB',
        usageNotes: ['2/day each', '3 charges', 'At will', 'Ritual'], spell: { entries: ['Saved spell description'] } });
      expect(entry.entity?.spellcastingAbilityDescription).toBe('Choose Intelligence or Charisma');
      entry.notes = [{ notes: ['Keep my note'] }]; entry.uses = [{ total: { kind: 'fixed', value: 3 }, used: 2 }]; entry.isAttuned = true;
      const sheet = emptyBasicCharacter(); sheet.inventory = [entry];
      const repository = new IndexedDbCharacterRepository(); await repository.save(sheet, 0);
      const restored = (await repository.get(sheet.character!.characterUuid!))!.sheet;
      expect(restored.spells).toEqual(sheet.spells);
      expect(restored.inventory![0]).toEqual(entry);
      const changedSpell = structuredClone(spell); changedSpell.data['entries'] = ['Updated attached spell description'];
      await cache.put(revision.id, [changedSpell]);
      const refreshed = await refreshCharacterDescriptions(restored, cache, revision);
      expect(refreshed.sheet.inventory![0].entity?.attachedSpells![0].spell?.entries).toEqual(['Updated attached spell description']);
      expect(refreshed.sheet.inventory![0].notes).toEqual(entry.notes);
      expect(refreshed.sheet.inventory![0].uses).toEqual(entry.uses);
      expect(refreshed.sheet.inventory![0].isAttuned).toBe(true);
    } finally { await cache.discard(revision.id); }
  });

  it('keeps unlinked references readable and preserves limited/rest/resource metadata without inventing recharge rules', async () => {
    const { item } = fixture();
    item.links = []; item.data['attachedSpells'] = { rest: { '1': ['Ward|TEST'] }, limited: { '2e': ['Ward|TEST'] },
      resource: { '4': ['Ward|TEST'] }, resourceName: 'Focus', ability: 'wis' };
    const result = await prepareItemAttachedSpells({ get: async () => { throw new Error('No guessed lookup'); } }, item, 'revision');
    expect(result.attachedSpells).toEqual([{ name: 'Ward', source: 'TEST', usageNotes: ['1/rest', '2 uses each; see item description', 'Focus cost: 4'] }]);
    expect(result.spellcastingAbilityDescription).toBe('Wisdom');
    item.data['attachedSpells'] = ['Ward|TEST'];
    expect((await prepareItemAttachedSpells({ get: async () => undefined }, item, 'revision')).attachedSpells![0].usageNotes).toEqual([]);
  });

  it('reports a missing linked spell rather than silently substituting another publication', async () => {
    const { item } = fixture();
    await expect(prepareItemAttachedSpells({ get: async () => undefined }, item, 'revision')).rejects.toThrow('Missing attached spell');
  });
});

it('links a Foundry-only homebrew cast to a matching item balance and keeps its recovery formula', async () => {
  const { item, spell, revision } = fixture();
  delete item.data['attachedSpells'];
  item.links = [];
  Object.assign(item.data, { charges: 6, recharge: 'dawn', rechargeAmount: '1d6', foundryActivities: [
    { type: 'cast', spell: { uuid: '@spell[Light|XPHB]', challenge: { save: 13, override: true } },
      consumption: { targets: [{ type: 'activityUses', value: '1' }] },
      uses: { max: '6', recovery: [{ period: 'dawn', type: 'formula', formula: '1d6' }] } },
    { type: 'cast', spell: { uuid: '@spell[Bad link' } },
  ] });
  const index = new ContentReferenceIndex();
  index.add(spell);
  item.links = linkContent(item, index).links;
  const entry = await createInventoryEntry({ get: async () => spell }, item, revision);
  expect(entry.entity?.attachedSpells?.[0].casts).toEqual([{ level: 0, mode: 'charges', dc: 13, pool: 'charges', cost: 1 }]);
  expect(entry.uses).toHaveLength(1);
  expect(entry.uses![0].freeUsesRegainCondition).toBe('ON_DAWN');
});
