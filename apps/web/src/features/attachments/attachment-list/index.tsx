import { LARGE_ATTACHMENT_RETENTION_MS } from '@bot-2ch/domain/limits';
import type { Attachment, EpochMillis, FileAttachment, ImageAttachment, VideoAttachment } from '@bot-2ch/domain/model';
import { ImageGalleryProvider, ImageGalleryTrigger } from '@bot-2ch/ui/image-gallery';
import type { GalleryImage } from '@bot-2ch/ui/image-gallery';
import { memo, useMemo } from 'react';
import { Link } from 'react-aria-components';
import { fileKindLabel, formatBytes, formatMonthDay, isoOf } from '../../format';
import { type ViewPolicy, useViewPolicy } from '../../share/view-policy';
import * as styles from './styles.css';

// The file URL (/files/:id, or the share host's) is not a route: a file downloads and the original image opens in a
// new tab, so the router never takes them.

const toGalleryImage = (image: ImageAttachment, fileURL: ViewPolicy['fileURL']): GalleryImage => ({
  id: image.id,
  src: fileURL(image.id),
  alt: image.alt ?? undefined,
  filename: image.filename,
  originalHref: fileURL(image.id),
  width: image.width,
  height: image.height,
});

const isGone = (attachment: Attachment): boolean => attachment.state.kind === 'gone';

/** A gone image has no preview to open, so it stays out of the gallery. */
const isLiveImage = (attachment: Attachment): attachment is ImageAttachment => attachment.kind === 'image' && !isGone(attachment);

const RETENTION_DAYS = LARGE_ATTACHMENT_RETENTION_MS / (24 * 60 * 60 * 1000);

const DateText = ({ at }: { readonly at: EpochMillis }) => <time dateTime={isoOf(at)}>{formatMonthDay(at)}</time>;

/** What the chip says about a large attachment's retention: until when it is kept, or when it was deleted. */
const RetentionNote = ({ attachment }: { readonly attachment: Attachment }) => {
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

const ChipLabel = ({ attachment }: { readonly attachment: Attachment }) => (
  <>
    <span className={styles.kind}>{fileKindLabel(attachment.filename, attachment.mime)}</span>
    <span className={styles.name}>{attachment.filename}</span>
    <span className={styles.size}>{formatBytes(attachment.bytes)}</span>
  </>
);

/** A file the Cron deleted after its retention: no link (/files/:id answers 410), faded; also stands in for a gone image or video. */
const GoneItem = ({ attachment }: { readonly attachment: Attachment }) => (
  <li className={styles.item}>
    <div className={styles.retainedRoot} data-gone="">
      <span className={styles.chipRow}>
        <ChipLabel attachment={attachment} />
      </span>
      <RetentionNote attachment={attachment} />
    </div>
  </li>
);

/** Inline image that opens the post's gallery; width / height reserve its box before it loads (no layout shift). */
const ImageItem = ({ image }: { readonly image: ImageAttachment }) => {
  const { fileURL } = useViewPolicy();
  return (
    <li className={styles.item}>
      <ImageGalleryTrigger className={styles.imageButton} imageID={image.id} aria-label={`Open image: ${image.filename}`}>
        <img className={styles.image} src={fileURL(image.id)} alt={image.alt ?? ''} width={image.width} height={image.height} loading="lazy" decoding="async" />
      </ImageGalleryTrigger>
    </li>
  );
};

/** Player, then the file as a download link; width / height (when the upload held them) reserve the box. */
const VideoItem = ({ video }: { readonly video: VideoAttachment }) => {
  const { fileURL } = useViewPolicy();
  const label = `${video.filename} (${formatBytes(video.bytes)})`;
  return (
    <li className={styles.item}>
      <figure className={styles.videoFigure}>
        {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- uploads carry no caption file; the board cannot author one */}
        <video
          className={styles.video}
          src={fileURL(video.id)}
          controls
          preload="metadata"
          playsInline
          width={video.width ?? undefined}
          height={video.height ?? undefined}
          aria-label={`Video: ${video.filename}`}
        />
        <figcaption className={styles.videoCaption}>
          <Link className={styles.videoDownload} href={fileURL(video.id)} download={video.filename} aria-label={`Download: ${label}`}>
            {label}
            <span aria-hidden="true">⬇</span>
          </Link>
        </figcaption>
      </figure>
    </li>
  );
};

/** Download chip: /files/:id answers files with Content-Disposition: attachment. */
const FileItem = ({ file }: { readonly file: FileAttachment }) => {
  const { fileURL } = useViewPolicy();
  return file.retainUntil === null ? (
    <li className={styles.item}>
      <Link className={styles.chip} href={fileURL(file.id)} download={file.filename}>
        <ChipLabel attachment={file} />
      </Link>
    </li>
  ) : (
    <li className={styles.item}>
      <div className={styles.retainedRoot}>
        <Link className={styles.chipRow} href={fileURL(file.id)} download={file.filename}>
          <ChipLabel attachment={file} />
        </Link>
        <RetentionNote attachment={file} />
      </div>
    </li>
  );
};

const AttachmentItem = ({ attachment }: { readonly attachment: Attachment }) => {
  if (isGone(attachment)) return <GoneItem attachment={attachment} />;
  switch (attachment.kind) {
    case 'image':
      return <ImageItem image={attachment} />;
    case 'video':
      return <VideoItem video={attachment} />;
    case 'file':
      return <FileItem file={attachment} />;
    default: {
      const _exhaustive: never = attachment;
      return _exhaustive;
    }
  }
};

/** A post's attachments (design spec §5): images and videos inline, other files as download chips. The post's images form one gallery. */
export const AttachmentList = memo(({ attachments }: { readonly attachments: readonly Attachment[] }) => {
  const { fileURL } = useViewPolicy();
  const images = useMemo(() => attachments.filter(isLiveImage).map((image) => toGalleryImage(image, fileURL)), [attachments, fileURL]);
  if (attachments.length === 0) return null;
  return (
    <ImageGalleryProvider images={images}>
      <ul className={styles.root} aria-label="Attachments">
        {attachments.map((attachment) => (
          <AttachmentItem key={attachment.id} attachment={attachment} />
        ))}
      </ul>
    </ImageGalleryProvider>
  );
});
AttachmentList.displayName = 'AttachmentList';
