// itemHash (S1 R3): the lower-case hex sha1 of an item text's UTF-8 bytes, synchronous and free of node: imports so a renderer can bundle it.
import { ItemHashSchema, type ItemHash } from './ids.ts';

const ROUND_CONSTANTS = [0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6] as const;

const rotl = (x: number, n: number): number => (x << n) | (x >>> (32 - n));

// The round's logical function: Ch in rounds 0-19, Maj in 40-59, Parity otherwise.
const mix = (round: number, [b, c, d]: readonly [number, number, number]): number => {
  if (round === 0) {
    return (b & c) | (~b & d);
  }
  if (round === 2) {
    return (b & c) | (b & d) | (c & d);
  }
  return b ^ c ^ d;
};

// The 80-word schedule and the round function of FIPS 180-4, section 6.1.2, over one 64-byte block.
const compress = (state: readonly number[], block: DataView, offset: number): number[] => {
  const w = new Uint32Array(80);
  for (let t = 0; t < 16; t += 1) {
    w[t] = block.getUint32(offset + t * 4);
  }
  for (let t = 16; t < 80; t += 1) {
    w[t] = rotl((w[t - 3] ?? 0) ^ (w[t - 8] ?? 0) ^ (w[t - 14] ?? 0) ^ (w[t - 16] ?? 0), 1);
  }
  let a = state[0] ?? 0;
  let b = state[1] ?? 0;
  let c = state[2] ?? 0;
  let d = state[3] ?? 0;
  let e = state[4] ?? 0;
  for (let t = 0; t < 80; t += 1) {
    const round = Math.floor(t / 20);
    const f = mix(round, [b, c, d]);
    const k = ROUND_CONSTANTS[round] ?? 0;
    const temp = (rotl(a, 5) + f + e + k + (w[t] ?? 0)) >>> 0;
    e = d;
    d = c;
    c = rotl(b, 30) >>> 0;
    b = a;
    a = temp;
  }
  return [a, b, c, d, e].map((word, i) => ((state[i] ?? 0) + word) >>> 0);
};

// Message padding: 0x80, zeros to 56 mod 64, then the bit length as a 64-bit big-endian number.
const pad = (bytes: Uint8Array): DataView => {
  const length = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(length);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bits = bytes.length * 8;
  view.setUint32(length - 8, Math.floor(bits / 0x100000000));
  view.setUint32(length - 4, bits >>> 0);
  return view;
};

/** The ItemHash of an item text: sha1 over its UTF-8 bytes, no normalisation. */
export const itemHash = (text: string): ItemHash => {
  const view = pad(new TextEncoder().encode(text));
  let state = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  for (let offset = 0; offset < view.byteLength; offset += 64) {
    state = compress(state, view, offset);
  }
  const hex = Array.from(state, (word) => word.toString(16).padStart(8, '0')).join('');
  return ItemHashSchema.parse(hex);
};
