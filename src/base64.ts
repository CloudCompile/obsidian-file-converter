const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

const LOOKUP = (() => {
  const table = new Uint8Array(256).fill(255);
  for (let index = 0; index < ALPHABET.length; index += 1) table[ALPHABET.charCodeAt(index)] = index;
  table['='.charCodeAt(0)] = 0;
  return table;
})();

const CHUNK = 0x8000;

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + CHUNK));
  }
  return btoa(binary);
}

export function base64ToBytes(data: string): Uint8Array {
  const clean = data.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  const length = clean.length;
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const out = new Uint8Array(((length * 3) >> 2) - padding);
  let position = 0;
  for (let index = 0; index < length; index += 4) {
    const a = LOOKUP[clean.charCodeAt(index)];
    const b = LOOKUP[clean.charCodeAt(index + 1)];
    const c = LOOKUP[clean.charCodeAt(index + 2)];
    const d = LOOKUP[clean.charCodeAt(index + 3)];
    const triple = (a << 18) | (b << 12) | (c << 6) | d;
    if (position < out.length) out[position++] = (triple >> 16) & 0xff;
    if (position < out.length) out[position++] = (triple >> 8) & 0xff;
    if (position < out.length) out[position++] = triple & 0xff;
  }
  return out;
}
