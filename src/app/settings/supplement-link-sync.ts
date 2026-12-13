import { parseSupplementLink, SupplementLink } from '../content/game-data-settings';
import { object } from '../content/content.model';

export interface CloudSupplementLink extends SupplementLink {
  deleted: boolean;
  revision: number;
}
export interface CachedSupplementLink extends CloudSupplementLink {
  pending?: string;
}

export function readSupplementLink(value: unknown): CloudSupplementLink | undefined {
  const row = object(value);
  const revision = row?.['revision'], deleted = row?.['deleted'];
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 0 || typeof deleted !== 'boolean') return;
  try { return { ...parseSupplementLink(value), revision, deleted }; }
  catch { return; }
}

export function mergeSupplementLink(local: CachedSupplementLink | undefined, remote: CloudSupplementLink): CachedSupplementLink {
  if (!local?.pending || (remote.revision > local.revision && remote.deleted === local.deleted)) return remote;
  if (remote.revision <= local.revision) return local;
  // A concurrent removal takes precedence over an addition made from an older revision.
  if (remote.deleted) return remote;
  return { ...local, revision: remote.revision };
}

export async function supplementLinkId(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}
