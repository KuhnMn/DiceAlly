import type { ContentRecord } from './content.model';
import { isReprinted, isReskinned } from './content-visibility';

const record = (data: ContentRecord['data']): ContentRecord => ({ key: 'test', kind: 'class', name: 'Test', publication: 'TEST', file: 'test.json', data, links: [] });

describe('Reprint metadata visibility', () => {
  it('recognizes explicit flags in both ordinary payloads and canonical reference definitions', () => {
    expect(isReprinted(record({ isReprinted: true }))).toBe(true);
    expect(isReprinted(record({ reprinted: true }))).toBe(true);
    const vehicle = { ...record({}), kind: 'vehicle', referenceDefinition: { version: 1, kind: 'vehicle', name: 'Old vehicle', source: 'TEST', isReprinted: true } } as ContentRecord;
    expect(isReprinted(vehicle)).toBe(true);
  });
  it('recognizes string and structured reprintedAs targets, including canonical reference payloads', () => {
    expect(isReprinted(record({ reprintedAs: ['Druid|XPHB'] }))).toBe(true);
    expect(isReprinted(record({ reprintedAs: [{ uid: 'Stars|Druid|XPHB|XPHB', edition: 'one' }] }))).toBe(true);
    const vehicle = { ...record({}), kind: 'vehicle', referenceDefinition: { version: 1, kind: 'vehicle', name: 'Old vehicle', source: 'TEST',
      reprintedAs: [{ uid: 'Vehicle|XDMG', tag: 'vehicle' }] } } as ContentRecord;
    expect(isReprinted(vehicle)).toBe(true);
  });
  it('does not infer reprints from edition, false flags, truthy strings/numbers or empty/malformed targets', () => {
    for (const data of [{}, { isReprinted: false }, { isReprinted: 'true' }, { reprinted: 1 }, { legacy: true },
      { reprintedAs: [] }, { reprintedAs: ['  '] }, { reprintedAs: 'Druid|XPHB' }, { reprintedAs: [{ uid: 1 }, null, {}] }]) {
      expect(isReprinted(record(data))).toBe(false);
    }
  });
});

describe('Reskin metadata visibility', () => {
  it('recognizes string and structured reskin references independently of reprints', () => {
    for (const reskinOf of [['Fighter|XPHB'], [{ uid: 'Fighter|XPHB', tag: 'class' }]]) {
      const reskin = record({ reskinOf });
      expect(isReskinned(reskin)).toBe(true);
      expect(isReprinted(reskin)).toBe(false);
    }
    const canonical = { ...record({}), referenceDefinition: { reskinOf: ['Fighter|XPHB'] } } as unknown as ContentRecord;
    expect(isReskinned(canonical)).toBe(true);
    expect(isReskinned(record({ reprintedAs: ['Fighter|XPHB'] }))).toBe(false);
  });

  it('ignores absent, empty and malformed references instead of inferring reskins', () => {
    for (const reskinOf of [undefined, true, 'Fighter|XPHB', [], ['  '], [{ uid: 1 }, null, {}]]) {
      expect(isReskinned(record({ reskinOf }))).toBe(false);
    }
  });
});
