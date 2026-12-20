import { fromBase64URL, toBase64URL } from './base64url';

/** The application server's ECDH key pair: random per message in production, fixed by the RFC example in tests. */
export type Bytes = Uint8Array<ArrayBuffer>;

export type ServerKeys = { readonly privateKey: CryptoKey; readonly publicRaw: Bytes };

const RECORD_SIZE = 4096;
const utf8 = (text: string): Bytes => new TextEncoder().encode(text);
const concat = (...parts: readonly Bytes[]): Bytes => {
  const out = new Uint8Array(parts.reduce((length, part) => length + part.length, 0));
  parts.reduce((offset, part) => {
    out.set(part, offset);
    return offset + part.length;
  }, 0);
  return out;
};

const hmac = async (key: Bytes, data: Bytes): Promise<Bytes> => {
  const imported = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', imported, data));
};

/** HKDF (RFC 5869) with one output block, which is all RFC 8291 needs. */
const hkdf = async (salt: Bytes, ikm: Bytes, info: Bytes, length: number): Promise<Bytes> => (await hmac(await hmac(salt, ikm), concat(info, new Uint8Array([1])))).slice(0, length);

const jwkOf = (publicRaw: Bytes) => ({ kty: 'EC', crv: 'P-256', x: toBase64URL(publicRaw.slice(1, 33)), y: toBase64URL(publicRaw.slice(33, 65)) });

/** A fixed ECDH key pair from its raw public key and private scalar (both base64url). */
export const importServerKeyPair = async (publicKey: string, privateKey: string): Promise<ServerKeys> => {
  const publicRaw = fromBase64URL(publicKey);
  return { privateKey: await crypto.subtle.importKey('jwk', { ...jwkOf(publicRaw), d: privateKey }, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']), publicRaw };
};

const freshServerKeys = async (): Promise<ServerKeys> => {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits'])) as CryptoKeyPair;
  return { privateKey: pair.privateKey, publicRaw: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)) };
};

export type EncryptInput = {
  readonly plaintext: Bytes;
  /** The subscription's p256dh (uncompressed P-256 point). */
  readonly uaPublic: Bytes;
  readonly authSecret: Bytes;
  readonly salt?: Bytes;
  readonly serverKeys?: ServerKeys;
};

/** RFC 8291 message encryption into a single aes128gcm record (RFC 8188): header, then the sealed plaintext + 0x02. */
export const encryptPayload = async (input: EncryptInput): Promise<Bytes> => {
  const salt = input.salt ?? crypto.getRandomValues(new Uint8Array(16));
  const server = input.serverKeys ?? (await freshServerKeys());
  const uaKey = await crypto.subtle.importKey('raw', input.uaPublic, { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const ecdhSecret = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, server.privateKey, 256));
  const keyInfo = concat(utf8('WebPush: info\0'), input.uaPublic, server.publicRaw);
  const ikm = await hkdf(input.authSecret, ecdhSecret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12);
  const aesKey = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, aesKey, concat(input.plaintext, new Uint8Array([2]))));
  const header = concat(salt, new Uint8Array([0, 0, RECORD_SIZE >> 8, 0, server.publicRaw.length]), server.publicRaw);
  return concat(header, sealed);
};
