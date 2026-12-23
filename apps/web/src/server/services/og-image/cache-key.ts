import type { CardContent } from './card';

/** Raise it when the card looks different for the same content, so images drawn before are not served. */
const LAYOUT_VERSION = 1;

const toHex = (buffer: ArrayBuffer): string => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** Names an image by what is drawn, never by the share's token. */
export const cacheKeyOf = async ({ title, board, postCount }: CardContent): Promise<string> =>
  toHex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([LAYOUT_VERSION, title, board, postCount]))));
