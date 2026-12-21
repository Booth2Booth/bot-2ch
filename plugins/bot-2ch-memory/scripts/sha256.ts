// FIPS 180-4: the first 32 bits of the fractional parts of the cube roots of the first 64 primes.
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da, 0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

const INITIAL: Words = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];

const BLOCK_BYTES = 64;

const rotr = (x: number, n: number): number => (x >>> n) | (x << (32 - n));

/** The message, a 0x80 byte, zeros up to 8 bytes short of a block boundary, then the bit length big-endian. */
const pad = (message: Uint8Array): DataView => {
  const length = Math.ceil((message.length + 9) / BLOCK_BYTES) * BLOCK_BYTES;
  const padded = new Uint8Array(length);
  padded.set(message);
  padded[message.length] = 0x80;
  const view = new DataView(padded.buffer);
  const bits = message.length * 8;
  view.setUint32(length - 8, Math.floor(bits / 0x1_0000_0000));
  view.setUint32(length - 4, bits >>> 0);
  return view;
};

const schedule = (view: DataView, offset: number): Uint32Array => {
  const w = new Uint32Array(64);
  for (let t = 0; t < 16; t = t + 1) w[t] = view.getUint32(offset + t * 4);
  for (let t = 16; t < 64; t = t + 1) {
    const w15 = w[t - 15] ?? 0;
    const w2 = w[t - 2] ?? 0;
    const s0 = rotr(w15, 7) ^ rotr(w15, 18) ^ (w15 >>> 3);
    const s1 = rotr(w2, 17) ^ rotr(w2, 19) ^ (w2 >>> 10);
    w[t] = (w[t - 16] ?? 0) + s0 + (w[t - 7] ?? 0) + s1;
  }
  return w;
};

type Words = readonly [number, number, number, number, number, number, number, number];

const ROUNDS = Array.from({ length: 64 }, (_, t) => t);

const round =
  (w: Uint32Array) =>
  ([a, b, c, d, e, f, g, h]: Words, t: number): Words => {
    const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
    const choice = (e & f) ^ (~e & g);
    const t1 = (h + s1 + choice + (K[t] ?? 0) + (w[t] ?? 0)) >>> 0;
    const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
    const majority = (a & b) ^ (a & c) ^ (b & c);
    return [(t1 + s0 + majority) >>> 0, a, b, c, (d + t1) >>> 0, e, f, g];
  };

/** One block folded into the running hash. */
const compress = (hash: Words, w: Uint32Array): Words => {
  const mixed = ROUNDS.reduce(round(w), hash);
  return [
    (hash[0] + mixed[0]) >>> 0,
    (hash[1] + mixed[1]) >>> 0,
    (hash[2] + mixed[2]) >>> 0,
    (hash[3] + mixed[3]) >>> 0,
    (hash[4] + mixed[4]) >>> 0,
    (hash[5] + mixed[5]) >>> 0,
    (hash[6] + mixed[6]) >>> 0,
    (hash[7] + mixed[7]) >>> 0,
  ];
};

/** SHA-256 of the text's UTF-8 bytes, synchronously and without node:crypto, which a mod cannot import. */
export const sha256 = (text: string): Uint8Array => {
  const view = pad(new TextEncoder().encode(text));
  const blocks = Array.from({ length: view.byteLength / BLOCK_BYTES }, (_, i) => i * BLOCK_BYTES);
  const hash = blocks.reduce((acc, offset) => compress(acc, schedule(view, offset)), INITIAL);
  const digest = new DataView(new ArrayBuffer(32));
  hash.forEach((word, i) => digest.setUint32(i * 4, word));
  return new Uint8Array(digest.buffer);
};

export const toHex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
