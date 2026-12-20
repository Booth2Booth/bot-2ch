import type { PushKeys } from './deliver';

/** The VAPID secrets are optional (design §7): not declared in the Worker config, so a deploy never needs them. */
export type PushSecrets = {
  readonly VAPID_PUBLIC_KEY?: string | undefined;
  readonly VAPID_PRIVATE_KEY?: string | undefined;
  readonly VAPID_SUBJECT?: string | undefined;
};

const present = (value: string | undefined): string | undefined => {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? undefined : trimmed;
};

/** All three, or none: a half-configured server answers PUSH_UNAVAILABLE. */
export const pushKeysOf = (vars: PushSecrets): PushKeys | undefined => {
  const publicKey = present(vars.VAPID_PUBLIC_KEY);
  const privateKey = present(vars.VAPID_PRIVATE_KEY);
  const subject = present(vars.VAPID_SUBJECT);
  return publicKey === undefined || privateKey === undefined || subject === undefined ? undefined : { publicKey, privateKey, subject };
};

/** An undeclared secret: the generated Env type does not list it, so read it by name. */
const optionalSecret = (env: object, name: keyof PushSecrets): string | undefined => {
  const value: unknown = Reflect.get(env, name);
  return typeof value === 'string' ? value : undefined;
};

export const pushSecretsOf = (env: object): PushSecrets => ({
  VAPID_PUBLIC_KEY: optionalSecret(env, 'VAPID_PUBLIC_KEY'),
  VAPID_PRIVATE_KEY: optionalSecret(env, 'VAPID_PRIVATE_KEY'),
  VAPID_SUBJECT: optionalSecret(env, 'VAPID_SUBJECT'),
});
