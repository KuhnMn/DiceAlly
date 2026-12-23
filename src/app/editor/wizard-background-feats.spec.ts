import { describe, expect, it } from 'vitest';
import { ContentRecord, entityKey } from '../content/content.model';
import { wizardBackgroundFeats } from './wizard-background-feats';

function record(kind: 'background' | 'feat', name: string, data: ContentRecord['data'] = {}): ContentRecord {
  return { kind, key: entityKey(kind, { name, source: 'XPHB' }), name, publication: 'XPHB', file: 'test.json', links: [], data };
}
const alert = record('feat', 'Alert', { category: 'O' });
const skilled = record('feat', 'Skilled', { category: 'O' });
const general = record('feat', 'General', { category: 'G' });
const records = new Map([alert, skilled, general].map(record => [record.key, record]));

describe('Wizard background feat grants', () => {
  it('resolves qualified fixed grants regardless of catalog visibility and reports missing content', () => {
    const background = record('background', 'Guard', { feats: [{ 'alert|xphb': true, 'missing|xphb': true }] });
    const result = wizardBackgroundFeats(background, records, {}, () => false);
    expect(result.feats).toEqual([alert]);
    expect(result.warnings).toEqual([expect.stringContaining('missing|xphb')]);
  });

  it('requires an explicit package and suggests its categories without excluding other feats', () => {
    const background = record('background', 'Scholar', { feats: [{ 'alert|xphb': true }, { anyFromCategory: { category: ['O'] } }] });
    const initial = wizardBackgroundFeats(background, records, {}, () => true);
    expect(initial.feats).toEqual([]);
    const answers: Record<string, string[]> = { [initial.choices[0].id]: ['1'] };
    const choice = wizardBackgroundFeats(background, records, answers, () => true).choices[1];
    expect(choice.candidates.map(candidate => candidate.value)).toEqual([alert.key, skilled.key, general.key]);
    answers[choice.id] = [general.key];
    expect(wizardBackgroundFeats(background, records, answers, () => true).feats).toEqual([general]);
    answers[choice.id] = [skilled.key];
    expect(wizardBackgroundFeats(background, records, answers, () => true).feats).toEqual([skilled]);
  });

  it('puts Origin and Dragonmark first for unrestricted backgrounds and preserves multi-select counts', () => {
    const background = record('background', 'Scout', { feats: [{ any: 2 }] });
    const mark = record('feat', 'Zephyr', { category: 'D' });
    const library = new Map(records).set(mark.key, mark);
    const [choice] = wizardBackgroundFeats(background, library, {}, () => true).choices;
    expect(choice.candidates.map(c => c.value)).toEqual([alert.key, skilled.key, mark.key, general.key]);
    expect(choice.candidates.map(c => c.badge)).toEqual(['O', 'O', 'D', 'G']);
    const result = wizardBackgroundFeats(background, library, { [choice.id]: [mark.key, general.key] }, () => true);
    expect(result.feats).toEqual([mark, general]);
  });

  it('enforces the count for open choices and respects catalog filters', () => {
    const background = record('background', 'Custom Grant', { feats: [{ any: 2 }] });
    const initial = wizardBackgroundFeats(background, records, {}, feat => feat !== general);
    const id = initial.choices[0].id;
    expect(initial.choices[0].candidates).toHaveLength(2);
    expect(wizardBackgroundFeats(background, records, { [id]: [alert.key] }, () => true).feats).toEqual([]);
    expect(wizardBackgroundFeats(background, records, { [id]: [alert.key, alert.key] }, () => true).feats).toEqual([]);
    expect(wizardBackgroundFeats(background, records, { [id]: [alert.key, skilled.key] }, () => true).feats).toEqual([alert, skilled]);
  });
});
