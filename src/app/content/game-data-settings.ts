import { ContentSource, HomebrewFile, SupplementProfile, object, validateSource } from './content.model';

export interface SupplementLink {
  url: string;
  profile: SupplementProfile;
}

export interface GameDataSettings {
  source?: ContentSource;
  supplements: SupplementLink[];
}

export function supplementUrl(value: string): URL {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) throw new Error('Enter an HTTPS URL for one JSON file.');
  if (!decodeURIComponent(url.pathname.split('/').at(-1) ?? '').toLowerCase().endsWith('.json')) {
    throw new Error('The URL must point to a single .json file.');
  }
  url.hash = '';
  return url;
}

export function supplementLinkKey(link: SupplementLink): string {
  return JSON.stringify([link.profile, link.url]);
}
export function installedSupplementLink(file: HomebrewFile | undefined): SupplementLink | undefined {
  if (!file?.url) return;
  try { return { url: supplementUrl(file.url).href, profile: file.profile ?? 'brew' }; }
  catch { return; }
}

/** Whitelist fields so documents and local upload metadata cannot enter the settings payload. */
export function parseRulesSource(value: unknown): ContentSource {
  const row = object(value);
  const owner = row?.['owner'], repository = row?.['repository'], branch = row?.['branch'], directory = row?.['directory'];
  if (typeof owner !== 'string' || typeof repository !== 'string' || typeof branch !== 'string' || typeof directory !== 'string') {
    throw new Error('Invalid rules library source.');
  }
  return validateSource({ owner, repository, branch, directory });
}

export function parseSupplementLink(value: unknown): SupplementLink {
  const row = object(value);
  const url = row?.['url'], profile = row?.['profile'];
  if (typeof url !== 'string' || url.length > 4096 || (profile !== 'brew' && profile !== 'ua')) {
    throw new Error('Invalid supplement link.');
  }
  return { url: supplementUrl(url).href, profile };
}
