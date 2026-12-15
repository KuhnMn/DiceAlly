const SHARE_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const SHARE_CODE_PATTERN = /^[A-HJ-NP-Z2-9]{16}$/;

export function parseShareCode(input: string): string | null {
  const code = input.trim().replace(/[-\s]/g, '').toUpperCase();
  return SHARE_CODE_PATTERN.test(code) ? code : null;
}

export function formatShareCode(code: string): string {
  return code.match(/.{1,4}/g)?.join('-') ?? '';
}

export function generateShareCode(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => SHARE_CODE_ALPHABET[byte % 32]).join('');
}
