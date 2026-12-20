import { describe, expect, it } from 'vitest';
import { pushKeysOf, pushSecretsOf } from './keys';

describe('pushKeysOf', () => {
  it('reads the three VAPID secrets, trimmed', () => {
    expect(pushKeysOf({ VAPID_PUBLIC_KEY: ' PUB ', VAPID_PRIVATE_KEY: 'PRIV\n', VAPID_SUBJECT: 'mailto:ops@example.com' })).toEqual({
      publicKey: 'PUB',
      privateKey: 'PRIV',
      subject: 'mailto:ops@example.com',
    });
  });

  it.each([
    ['nothing set', {}],
    ['no subject', { VAPID_PUBLIC_KEY: 'PUB', VAPID_PRIVATE_KEY: 'PRIV' }],
    ['a blank private key', { VAPID_PUBLIC_KEY: 'PUB', VAPID_PRIVATE_KEY: '  ', VAPID_SUBJECT: 'mailto:a@example.com' }],
    ['no public key', { VAPID_PRIVATE_KEY: 'PRIV', VAPID_SUBJECT: 'mailto:a@example.com' }],
  ])('is undefined with %s', (_name, vars) => {
    expect(pushKeysOf(vars)).toBeUndefined();
  });
});

describe('pushSecretsOf', () => {
  it('picks the VAPID strings off the Worker env and ignores anything else', () => {
    expect(pushSecretsOf({ VAPID_PUBLIC_KEY: 'PUB', VAPID_PRIVATE_KEY: 'PRIV', VAPID_SUBJECT: 'mailto:a@example.com', OTHER: 'x' })).toEqual({
      VAPID_PUBLIC_KEY: 'PUB',
      VAPID_PRIVATE_KEY: 'PRIV',
      VAPID_SUBJECT: 'mailto:a@example.com',
    });
    expect(pushSecretsOf({ VAPID_PUBLIC_KEY: 7 })).toEqual({ VAPID_PUBLIC_KEY: undefined, VAPID_PRIVATE_KEY: undefined, VAPID_SUBJECT: undefined });
  });
});
