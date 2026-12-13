import { mergeSupplementLink, readSupplementLink } from './supplement-link-sync';

describe('Supplement link reconciliation', () => {
  const link = { url: 'https://example.org/options.json', profile: 'ua' as const };
  it('prevents a stale offline add from restoring a remotely removed link', () => {
    const removed = { ...link, deleted: true, revision: 2 };
    expect(mergeSupplementLink({ ...link, deleted: false, revision: 0, pending: 'offline' }, removed)).toEqual(removed);
    const restored = { ...link, deleted: false, revision: 2, pending: 'explicit' };
    expect(mergeSupplementLink(restored, removed)).toEqual(restored);
  });
  it('rebases a pending removal over a newer addition and validates cloud records', () => {
    const removed = { ...link, deleted: true, revision: 1, pending: 'offline' };
    expect(mergeSupplementLink(removed, { ...link, deleted: false, revision: 2 })).toEqual({ ...removed, revision: 2 });
    expect(readSupplementLink({ ...link, revision: 2, deleted: true })).toEqual({ ...link, revision: 2, deleted: true });
    expect(readSupplementLink({ ...link, revision: 2, deleted: true, url: 'http://example.org/options.json' })).toBeUndefined();
  });
});
