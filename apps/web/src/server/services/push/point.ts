import { fromBase64URL } from './base64url';

/** Whether a p256dh is a public key WebCrypto accepts: importing the raw point rejects one off the P-256 curve. */
export const isP256Point = async (p256dh: string): Promise<boolean> => {
  try {
    await crypto.subtle.importKey('raw', fromBase64URL(p256dh), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
    return true;
  } catch {
    return false;
  }
};
