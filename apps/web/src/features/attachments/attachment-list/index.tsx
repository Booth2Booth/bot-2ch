import { LARGE_ATTACHMENT_RETENTION_MS } from '@bot-2ch/domain/limits';
import type { Attachment, AttachmentID, AttachmentKind, EpochMillis, FileAttachment, ImageAttachment, MaskedAttachment, VideoAttachment } from '@bot-2ch/domain/model';
import { isNeverShared } from '@bot-2ch/domain/share-serving';
import { ImageGalleryProvider, ImageGalleryTrigger } from '@bot-2ch/ui/image-gallery';
import type { GalleryImage } from '@bot-2ch/ui/image-gallery';
import { type CSSProperties, type ReactNode, memo, useCallback, useMemo, useState } from 'react';
import { Link } from 'react-aria-components';
import { fileKindLabel, formatBytes, formatMonthDay, isoOf } from '../../format';
import { type ViewPolicy, useViewPolicy } from '../../share/view-policy';
import { FOR_PEOPLE, MaskedMark } from '../masked-mark';
import * as styles from './styles.css';
import { type OnWithheld, useWithheld } from './use-withheld';

// The file URL (/files/:id, or the share host's) is not a route: a file downloads and the original image opens in a
// new tab, so the router never takes them.

type Listed<T extends Attachment> = T extends Attachment ? Omit<T, 'bytes' | 'sha256' | 'createdAt'> & { readonly bytes?: number } : never;

/** The share host does not tell how large the stored file is. */
type ListedAttachment = Listed<Attachment>;

/** What a reader who does not get a masked attachment is told. */
type ListedMasked = Omit<MaskedAttachment, 'bytes'> & { readonly bytes?: number };

type ListedShown = ListedAttachment | ListedMasked;

const toGalleryImage = (image: Listed<ImageAttachment>, fileURL: ViewPolicy['fileURL']): GalleryImage => ({
  id: image.id,
  src: fileURL(image.id),
  alt: image.alt ?? undefined,
  filename: image.filename,
  originalHref: fileURL(image.id),
  width: image.width,
  height: image.height,
  note: image.masked ? FOR_PEOPLE : undefined,
});

const isGone = (attachment: ListedShown): boolean => attachment.state.kind === 'gone';

/** A gone image has no preview to open, so it stays out of the gallery. */
const isLiveImage = (attachment: ListedShown): attachment is Listed<ImageAttachment> => attachment.kind === 'image' && !isGone(attachment);

const RETENTION_DAYS = LARGE_ATTACHMENT_RETENTION_MS / (24 * 60 * 60 * 1000);

const DateText = ({ at }: { readonly at: EpochMillis }) => <time dateTime={isoOf(at)}>{formatMonthDay(at)}</time>;

/** What the chip says about a large attachment's retention: until when it is kept, or when it was deleted. */
const RetentionNote = ({ attachment }: { readonly attachment: ListedAttachment }) => {
  if (attachment.state.kind === 'gone') {
    return (
      <small className={styles.note} data-gone="">
        保存期間（{RETENTION_DAYS} 日）を過ぎたため削除されました（
        <DateText at={attachment.state.goneAt} />）
      </small>
    );
  }
  if (attachment.retainUntil === null) return null;
  return (
    <small className={styles.note}>
      <DateText at={attachment.retainUntil} /> まで保存
    </small>
  );
};

const ChipLabel = ({ attachment }: { readonly attachment: ListedAttachment }) => (
  <>
    <span className={styles.kind}>{fileKindLabel(attachment.filename, attachment.mime)}</span>
    <span className={styles.name}>{attachment.filename}</span>
    {attachment.bytes === undefined ? null : <span className={styles.size}>{formatBytes(attachment.bytes)}</span>}
  </>
);

/** The list item of a chip, with the mark beside it when bots cannot read the file. */
const ChipItem = ({ isMasked, children }: { readonly isMasked: boolean; readonly children: ReactNode }) => (
  <li className={styles.markedItem}>
    {children}
    {isMasked ? <MaskedMark placement="inline" /> : null}
  </li>
);

/** The chip of a file that cannot be had: no link, faded, with a line that says why. */
const UnavailableChip = ({ label, children }: { readonly label: ReactNode; readonly children: ReactNode }) => (
  <div className={styles.retainedRoot} data-gone="">
    <span className={styles.chipRow}>{label}</span>
    {children}
  </div>
);

const UnavailableItem = ({ attachment, children }: { readonly attachment: ListedAttachment; readonly children: ReactNode }) => (
  <ChipItem isMasked={attachment.masked}>
    <UnavailableChip label={<ChipLabel attachment={attachment} />}>{children}</UnavailableChip>
  </ChipItem>
);

const kindName = (kind: AttachmentKind): string => {
  switch (kind) {
    case 'image':
      return '画像';
    case 'video':
      return '動画';
    case 'file':
      return 'ファイル';
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
};

/** A masked attachment for whoever does not get it: its kind, and its size where that is told. */
const MaskedItem = ({ attachment }: { readonly attachment: ListedMasked }) => {
  const { mayWithhold } = useViewPolicy();
  const label = (
    <>
      <span className={styles.kind}>{kindName(attachment.of)}</span>
      {attachment.bytes === undefined ? null : <span className={styles.size}>{formatBytes(attachment.bytes)}</span>}
    </>
  );
  return (
    <li className={styles.item}>
      <UnavailableChip label={label}>
        <small className={styles.note} data-gone="">
          {mayWithhold ? 'この添付は公開ページでは表示できません' : 'この添付は人だけに表示されます'}
        </small>
      </UnavailableChip>
    </li>
  );
};

/** A file the Cron deleted after its retention (/files/:id answers 410); also stands in for a gone image or video. */
const GoneItem = ({ attachment }: { readonly attachment: ListedAttachment }) => (
  <UnavailableItem attachment={attachment}>
    <RetentionNote attachment={attachment} />
  </UnavailableItem>
);

/** A file that the share host does not send, because it cannot take out what the public must not see. */
const WithheldItem = ({ attachment }: { readonly attachment: ListedAttachment }) => (
  <UnavailableItem attachment={attachment}>
    <small className={styles.note} data-gone="">
      このファイルは公開ページでは表示できません
    </small>
  </UnavailableItem>
);

const sizeOf = ({ width, height }: Pick<ImageAttachment, 'width' | 'height'>): CSSProperties => ({ '--image-width': width, '--image-ratio': width / height }) as CSSProperties;

/** Inline image that opens the post's gallery; its stored size reserves the box before it loads (no layout shift). */
const ImageItem = ({ image, onWithheld }: { readonly image: Listed<ImageAttachment>; readonly onWithheld: OnWithheld }) => {
  const { url, handleError, mediaRef } = useWithheld(image.id, onWithheld);
  return (
    <li className={styles.item} data-masked={image.masked ? '' : undefined}>
      <ImageGalleryTrigger className={styles.imageButton} imageID={image.id} aria-label={`Open image: ${image.filename}${image.masked ? `（${FOR_PEOPLE}）` : ''}`}>
        <img
          ref={mediaRef}
          onError={handleError}
          className={styles.image}
          src={url}
          alt={image.alt ?? ''}
          width={image.width}
          height={image.height}
          loading="lazy"
          decoding="async"
          // oxlint-disable-next-line react/forbid-dom-props -- the stored size is a per-image value the width is computed from
          style={sizeOf(image)}
        />
        {image.masked ? <MaskedMark placement="corner" /> : null}
      </ImageGalleryTrigger>
    </li>
  );
};

/** WebKit sends no `Sec-Fetch-*` for `<a download>`, so a masked file would be refused: there the server names it. */
const downloadLink = ({ masked, filename }: Pick<ListedAttachment, 'masked' | 'filename'>, url: string): { readonly href: string; readonly download?: string } =>
  masked ? { href: `${url}?download` } : { href: url, download: filename };

/** Player, then the file as a download link; width / height (when the upload held them) reserve the box. */
const VideoItem = ({ video, onWithheld }: { readonly video: Listed<VideoAttachment>; readonly onWithheld: OnWithheld }) => {
  const { url, handleError, mediaRef } = useWithheld(video.id, onWithheld);
  const label = video.bytes === undefined ? video.filename : `${video.filename} (${formatBytes(video.bytes)})`;
  return (
    <li className={styles.item}>
      <figure className={styles.videoFigure}>
        {video.masked ? <MaskedMark placement="corner" /> : null}
        {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- uploads carry no caption file; the board cannot author one */}
        <video
          ref={mediaRef}
          className={styles.video}
          src={url}
          controls
          onError={handleError}
          preload="metadata"
          playsInline
          width={video.width ?? undefined}
          height={video.height ?? undefined}
          aria-label={`Video: ${video.filename}`}
        />
        <figcaption className={styles.videoCaption}>
          <Link className={styles.videoDownload} {...downloadLink(video, url)} aria-label={`Download: ${label}`}>
            {label}
            <span aria-hidden="true">⬇</span>
          </Link>
        </figcaption>
      </figure>
    </li>
  );
};

/** Download chip: /files/:id answers files with Content-Disposition: attachment. */
const FileItem = ({ file }: { readonly file: Listed<FileAttachment> }) => {
  const { fileURL } = useViewPolicy();
  return file.retainUntil === null ? (
    <ChipItem isMasked={file.masked}>
      <Link className={styles.chip} {...downloadLink(file, fileURL(file.id))}>
        <ChipLabel attachment={file} />
      </Link>
    </ChipItem>
  ) : (
    <ChipItem isMasked={file.masked}>
      <div className={styles.retainedRoot}>
        <Link className={styles.chipRow} {...downloadLink(file, fileURL(file.id))}>
          <ChipLabel attachment={file} />
        </Link>
        <RetentionNote attachment={file} />
      </div>
    </ChipItem>
  );
};

type AttachmentItemProps = { readonly attachment: ListedShown; readonly isWithheld: boolean; readonly onWithheld: OnWithheld };

const AttachmentItem = ({ attachment, isWithheld, onWithheld }: AttachmentItemProps) => {
  if (attachment.kind === 'masked') return <MaskedItem attachment={attachment} />;
  if (isGone(attachment)) return <GoneItem attachment={attachment} />;
  if (isWithheld) return <WithheldItem attachment={attachment} />;
  switch (attachment.kind) {
    case 'image':
      return <ImageItem image={attachment} onWithheld={onWithheld} />;
    case 'video':
      return <VideoItem video={attachment} onWithheld={onWithheld} />;
    case 'file':
      return <FileItem file={attachment} />;
    default: {
      const _exhaustive: never = attachment;
      return _exhaustive;
    }
  }
};

/** A type that the share host never sends. */
const isRefusedType = (attachment: ListedShown): boolean => attachment.kind !== 'masked' && isNeverShared(attachment.mime);

const NONE_REFUSED: ReadonlySet<AttachmentID> = new Set();

/** A post's attachments (design spec §5): images and videos inline, other files as download chips. The post's images form one gallery. */
export const AttachmentList = memo(({ attachments }: { readonly attachments: readonly ListedShown[] }) => {
  const { fileURL, mayWithhold } = useViewPolicy();
  const [refused, setRefused] = useState<ReadonlySet<AttachmentID>>(NONE_REFUSED);
  const handleWithheld = useCallback((id: AttachmentID) => setRefused((before) => new Set([...before, id])), []);
  const images = useMemo(
    () =>
      attachments
        .filter(isLiveImage)
        .filter(({ id }) => !refused.has(id))
        .map((image) => toGalleryImage(image, fileURL)),
    [attachments, refused, fileURL],
  );
  if (attachments.length === 0) return null;
  return (
    <ImageGalleryProvider images={images}>
      <ul className={styles.root} aria-label="Attachments">
        {attachments.map((attachment) => (
          <AttachmentItem key={attachment.id} attachment={attachment} isWithheld={refused.has(attachment.id) || (mayWithhold && isRefusedType(attachment))} onWithheld={handleWithheld} />
        ))}
      </ul>
    </ImageGalleryProvider>
  );
});
AttachmentList.displayName = 'AttachmentList';
