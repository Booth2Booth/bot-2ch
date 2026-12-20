import { fromBase64URL, toBase64URL } from './base64url';

export type VAPIDInput = {
  readonly endpoint: string;
  /** mailto: or https: contact (RFC 8292 §2.1). */
  readonly subject: string;
  /** Uncompressed P-256 public key, base64url. */
  readonly publicKey: string;
  /** The private scalar d, base64url. */
  readonly privateKey: string;
  readonly now: number;
};

/** Push services reject an exp more than 24 h ahead; 12 h leaves room for clock skew. */
const TOKEN_LIFETIME_S = 12 * 3600;

const encodeJSON = (value: unknown): string => toBase64URL(new TextEncoder().encode(JSON.stringify(value)));

const signingKey = (publicKey: string, privateKey: string): Promise<CryptoKey> => {
  const raw = fromBase64URL(publicKey);
  const jwk = { kty: 'EC', crv: 'P-256', x: toBase64URL(raw.slice(1, 33)), y: toBase64URL(raw.slice(33, 65)), d: privateKey };
  return crypto.subtle.importKey('jwk', jwk, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
};

/** The Authorization header value: `vapid t=<ES256 JWT>, k=<public key>` (RFC 8292 §3). */
export const vapidAuthorization = async (input: VAPIDInput): Promise<string> => {
  const unsigned = `${encodeJSON({ typ: 'JWT', alg: 'ES256' })}.${encodeJSON({ aud: new URL(input.endpoint).origin, exp: Math.floor(input.now / 1000) + TOKEN_LIFETIME_S, sub: input.subject })}`;
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, await signingKey(input.publicKey, input.privateKey), new TextEncoder().encode(unsigned));
  return `vapid t=${unsigned}.${toBase64URL(new Uint8Array(signature))}, k=${input.publicKey}`;
};
