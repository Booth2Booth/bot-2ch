import { z } from 'zod';
import { isAllowedPushEndpoint } from './endpoint';

const BASE64URL = /^[A-Za-z0-9_-]+$/;

const decodedLength = (text: string): number => Math.floor((text.length * 3) / 4);

const base64urlBytes = (bytes: number) =>
  z
    .string()
    .regex(BASE64URL, 'must be unpadded base64url')
    .refine((text) => decodedLength(text) === bytes, `must encode ${bytes} bytes`);

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The first decoded byte: 6 bits from the first character and the top 2 bits of the second. */
const firstByte = (text: string): number => (ALPHABET.indexOf(text.charAt(0)) << 2) | (ALPHABET.indexOf(text.charAt(1)) >> 4);

/** An uncompressed P-256 point: 65 bytes starting with 0x04. Whether it lies on the curve is checked with WebCrypto at subscribe time. */
const p256dhSchema = base64urlBytes(65).refine((text) => firstByte(text) === 0x04, 'must be an uncompressed P-256 point');

/** PushSubscription.toJSON() (expirationTime is ignored). */
export const pushSubscriptionSchema = z.object({
  endpoint: z.string().max(1024).refine(isAllowedPushEndpoint, 'must be an https URL of a known push service'),
  keys: z.object({ p256dh: p256dhSchema, auth: base64urlBytes(16) }),
});

export type PushSubscriptionInput = z.output<typeof pushSubscriptionSchema>;
