import { describe, expect, it } from 'vitest';
import { fromBase64URL, toBase64URL } from './base64url';
import { encryptPayload, importServerKeyPair } from './encrypt';

// RFC 8291 §5 and Appendix A.
const RFC = {
  plaintext: 'V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24',
  asPublic: 'BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  asPrivate: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',
  uaPublic: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
  salt: 'DGv6ra1nlYgDCS1FRnbzlw',
  authSecret: 'BTBZMqHH6r4Tts7J_aSIgg', // gitleaks:allow (public RFC 8291 Appendix A test vector)
  header: 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8',
  ciphertext: '8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ',
};

describe('base64url', () => {
  it('round-trips without padding', () => {
    const bytes = new Uint8Array([0, 255, 62, 63, 1]);
    expect(toBase64URL(bytes)).toBe('AP8-PwE');
    expect(fromBase64URL('AP8-PwE')).toEqual(bytes);
  });
});

describe('encryptPayload (RFC 8291 aes128gcm)', () => {
  it('reproduces the RFC 8291 example', async () => {
    const serverKeys = await importServerKeyPair(RFC.asPublic, RFC.asPrivate);
    const body = await encryptPayload({
      plaintext: fromBase64URL(RFC.plaintext),
      uaPublic: fromBase64URL(RFC.uaPublic),
      authSecret: fromBase64URL(RFC.authSecret),
      salt: fromBase64URL(RFC.salt),
      serverKeys,
    });
    expect(body.slice(0, 86)).toEqual(fromBase64URL(RFC.header));
    expect(body.slice(86)).toEqual(fromBase64URL(RFC.ciphertext));
    expect(body.length).toBe(86 + fromBase64URL(RFC.ciphertext).length);
  });

  it('keeps an imported private key inside WebCrypto', async () => {
    const serverKeys = await importServerKeyPair(RFC.asPublic, RFC.asPrivate);
    expect(serverKeys.privateKey.extractable).toBe(false);
    expect(serverKeys.publicRaw).toEqual(fromBase64URL(RFC.asPublic));
  });

  it('draws a fresh key pair and salt when none is given', async () => {
    const one = await encryptPayload({ plaintext: new Uint8Array([1]), uaPublic: fromBase64URL(RFC.uaPublic), authSecret: fromBase64URL(RFC.authSecret) });
    const two = await encryptPayload({ plaintext: new Uint8Array([1]), uaPublic: fromBase64URL(RFC.uaPublic), authSecret: fromBase64URL(RFC.authSecret) });
    expect(one.slice(0, 16)).not.toEqual(two.slice(0, 16));
    expect(one.slice(21, 86)).not.toEqual(two.slice(21, 86));
    expect(one.slice(16, 21)).toEqual(new Uint8Array([0, 0, 16, 0, 65]));
  });
});
