import { z } from 'zod';
import { isAllowedPushEndpoint } from './endpoint';

const BASE64URL = /^[A-Za-z0-9_-]+$/;

const decodedLength = (text: string): number => Math.floor((text.length * 3) / 4);

const base64urlBytes = (bytes: number) =>
  z
    .string()
    .regex(BASE64URL, 'must be unpadded base64url')
    .refine((text) => decodedLength(text) === bytes, `must encode ${bytes} bytes`);

/** An uncompressed P-256 point starts with 0x04, which base64url spells as "B" in its first character. */
const p256dhSchema = base64urlBytes(65).refine((text) => text.startsWith('B'), 'must be an uncompressed P-256 point');

/** PushSubscription.toJSON() (expirationTime is ignored). */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().max(1024).refine(isAllowedPushEndpoint, 'must be an https URL of a known push service'),
  keys: z.object({ p256dh: p256dhSchema, auth: base64urlBytes(16) }),
});

export type PushSubscriptionInput = z.output<typeof pushSubscriptionSchema>;
