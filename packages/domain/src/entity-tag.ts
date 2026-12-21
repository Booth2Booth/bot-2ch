import type { Attachment } from './model';

/** The strong ETag of an attachment: its SHA-256, or its id when it was stored without one (attachments never change). */
export const entityTagOf = (attachment: Pick<Attachment, 'id' | 'sha256'>): string => `"${attachment.sha256 ?? attachment.id}"`;
