import type { AttachmentID, FileAttachment, ImageAttachment, VideoAttachment } from '@bot-2ch/domain/model';

export const IMAGE_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4T5' as AttachmentID;
export const FILE_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4T6' as AttachmentID;
export const VIDEO_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4T7' as AttachmentID;
export const SECOND_IMAGE_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4T8' as AttachmentID;
export const LARGE_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4T9' as AttachmentID;

/** 30 days after createdAt (LARGE_ATTACHMENT_RETENTION_MS). */
export const LARGE_RETAIN_UNTIL = 1_702_592_000_000;
export const LARGE_GONE_AT = LARGE_RETAIN_UNTIL + 3_600_000;

export const imageAttachment: ImageAttachment = {
  id: IMAGE_ID,
  kind: 'image',
  filename: 'cat.png',
  mime: 'image/png',
  bytes: 1234,
  sha256: 'abc123',
  createdAt: 1_700_000_000_000,
  retainUntil: null,
  state: { kind: 'attached', attachedAt: 1_700_000_000_500 },
  width: 640,
  height: 480,
  alt: 'a cat',
};

export const fileAttachment: FileAttachment = {
  id: FILE_ID,
  kind: 'file',
  filename: "report (final)'s*.html",
  mime: 'text/html',
  bytes: 99,
  sha256: 'def456',
  createdAt: 1_700_000_000_000,
  retainUntil: null,
  state: { kind: 'pending', expiresAt: 1_700_086_400_000 },
};

export const videoAttachment: VideoAttachment = {
  id: VIDEO_ID,
  kind: 'video',
  filename: 'demo.mp4',
  mime: 'video/mp4',
  bytes: 40_055_603,
  sha256: 'fed789',
  createdAt: 1_700_000_000_000,
  retainUntil: null,
  state: { kind: 'attached', attachedAt: 1_700_000_000_500 },
  width: 1280,
  height: 720,
};

/** A file over 1 GiB, attached and still kept. */
export const largeFile: FileAttachment = {
  id: LARGE_ID,
  kind: 'file',
  filename: 'model-q4.gguf',
  mime: 'application/octet-stream',
  bytes: 16_900_000_000,
  sha256: null,
  createdAt: 1_700_000_000_000,
  retainUntil: LARGE_RETAIN_UNTIL,
  state: { kind: 'attached', attachedAt: 1_700_000_000_500 },
};

/** The same file once its retention ran out (the Cron retired it an hour later). */
export const goneFile: FileAttachment = { ...largeFile, state: { kind: 'gone', goneAt: LARGE_GONE_AT } };
