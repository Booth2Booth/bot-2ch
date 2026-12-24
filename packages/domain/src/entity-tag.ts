import type { Attachment } from './model';

/** The strong ETag of an attachment: its SHA-256, or its id when it was stored without one (attachments never change). */
export const entityTagOf = (attachment: Pick<Attachment, 'id' | 'sha256'>): string => `"${attachment.sha256 ?? attachment.id}"`;

/** Goes up when the share host starts to serve other bytes for the same file. */
const PUBLIC_VERSION = 1;

/** The strong ETag on the share host. Its bytes are not the stored ones, and the digest of those stays inside Access. */
export const publicEntityTagOf = ({ id }: Pick<Attachment, 'id'>): string => `"${id}-public-${PUBLIC_VERSION}"`;
