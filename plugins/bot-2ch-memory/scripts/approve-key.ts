import { fromThrowable } from './result.ts';

const hexOf = (char: string): string => `%${char.charCodeAt(0).toString(16).toUpperCase()}`;

// encodeURIComponent leaves !'()* as they are, and a shell reads those.
const encodeSegment = (segment: string): string => encodeURIComponent(segment).replace(/[!'()*]/g, hexOf);

// Half a surrogate pair has no UTF-8, and encodeURIComponent throws on it.
const LONE_SURROGATE = /\p{Surrogate}/gu;

/** A project's key as one word of [A-Za-z0-9._~/%-], which a shell and a reader take as written. */
export const encodeKey = (key: string): string => key.replace(LONE_SURROGATE, '\ufffd').split('/').map(encodeSegment).join('/');

/** The key encodeKey wrote; null for text that is no key. */
export const decodeKey = (text: string): string | null => {
  const decoded = fromThrowable(() => decodeURIComponent(text), String);
  return decoded.ok && decoded.value !== '' ? decoded.value : null;
};
