/** A VAPID key pair (RFC 8292) for the Worker's optional secrets VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY. */
export type VAPIDKeys = { readonly publicKey: string; readonly privateKey: string };

const toBase64URL = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');

/** The uncompressed P-256 public key and the raw private scalar d, both unpadded base64url. */
export const generateVAPIDKeys = async (): Promise<VAPIDKeys> => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey));
  const { d = '' } = await crypto.subtle.exportKey('jwk', pair.privateKey);
  return { publicKey: toBase64URL(publicRaw), privateKey: d };
};
