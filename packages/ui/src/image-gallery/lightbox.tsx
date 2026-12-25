import { memo, useCallback, useEffect } from 'react';
import type { CSSProperties, MouseEvent } from 'react';
import { Dialog, Link, Modal, ModalOverlay } from 'react-aria-components';
import { IconButton } from '../icon-button';
import { ChevronLeftIcon, ChevronRightIcon, CloseIcon, ExternalLinkIcon } from '../icons';
import type { GalleryImage } from './image';
import * as styles from './styles.css';

type LightboxProps = {
  readonly image: GalleryImage;
  readonly index: number;
  readonly count: number;
  readonly hasPrevious: boolean;
  readonly hasNext: boolean;
  readonly onMove: (step: 1 | -1) => void;
  readonly onClose: () => void;
};

const STEP_BY_KEY: ReadonlyMap<string, 1 | -1> = new Map([
  ['ArrowRight', 1],
  ['ArrowLeft', -1],
]);

const useArrowKeys = (onMove: (step: 1 | -1) => void): void => {
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: subscribe to the arrow keys while the dialog is open; focus may sit on any control in it.
    const handleKeyDown = (event: KeyboardEvent): void => {
      const step = STEP_BY_KEY.get(event.key);
      if (step === undefined) return;
      event.preventDefault();
      onMove(step);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onMove]);
};

const ratioOf = (image: GalleryImage): CSSProperties | undefined => {
  if (image.width === undefined || image.height === undefined) return undefined;
  return { '--gallery-ratio': image.width / image.height } as CSSProperties;
};

/** The image in a stage that closes the gallery when its empty area is clicked. */
const Stage = ({ image, onClose }: { readonly image: GalleryImage; readonly onClose: () => void }) => {
  const handleClick = useCallback(
    (event: MouseEvent<HTMLElement>) => {
      if (event.target === event.currentTarget) onClose();
    },
    [onClose],
  );
  return (
    // oxlint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions -- a pointer shortcut; Esc and the Close button are the keyboard path
    <figure className={styles.stage} onClick={handleClick}>
      <img
        key={image.id}
        className={styles.image}
        src={image.src}
        alt={image.alt ?? image.filename}
        width={image.width}
        height={image.height}
        decoding="async"
        // oxlint-disable-next-line react/forbid-dom-props -- the aspect ratio is a per-image value the stage sizes the box from
        style={ratioOf(image)}
      />
    </figure>
  );
};

const TopBar = ({ index, count, note }: { readonly index: number; readonly count: number; readonly note?: string }) => (
  <div className={styles.bar}>
    <span className={styles.counterRoot} aria-live="polite">
      <span className={styles.counter}>{`${index + 1} / ${count}`}</span>
      {note === undefined ? null : <span className={styles.note}>{note}</span>}
    </span>
    <IconButton slot="close" aria-label="Close" size="lg" variant="outline">
      <CloseIcon />
    </IconButton>
  </div>
);

const BottomBar = ({ image }: { readonly image: GalleryImage }) => (
  <div className={styles.bar}>
    <span className={styles.filename}>{image.filename}</span>
    <Link className={styles.original} href={image.originalHref} target="_blank" rel="noopener">
      Open original
      <ExternalLinkIcon />
    </Link>
  </div>
);

/** Full-screen view of one gallery image: counter and close on top, prev / next beside, filename and original below. */
export const Lightbox = memo(({ image, index, count, hasPrevious, hasNext, onMove, onClose }: LightboxProps) => {
  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) onClose();
    },
    [onClose],
  );
  const handlePrevious = useCallback(() => onMove(-1), [onMove]);
  const handleNext = useCallback(() => onMove(1), [onMove]);
  useArrowKeys(onMove);

  return (
    <ModalOverlay className={styles.overlay} isOpen isDismissable onOpenChange={handleOpenChange}>
      <Modal className={styles.modal}>
        <Dialog className={styles.root} aria-label={image.filename}>
          <TopBar index={index} count={count} note={image.note} />
          {/* An end stays focusable (aria-disabled, not disabled): disabling the focused button would drop focus out of the modal. */}
          <IconButton aria-label="Previous image" size="lg" variant="outline" aria-disabled={hasPrevious ? undefined : 'true'} onPress={handlePrevious}>
            <ChevronLeftIcon />
          </IconButton>
          <Stage image={image} onClose={onClose} />
          <IconButton aria-label="Next image" size="lg" variant="outline" aria-disabled={hasNext ? undefined : 'true'} onPress={handleNext}>
            <ChevronRightIcon />
          </IconButton>
          <BottomBar image={image} />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
});
Lightbox.displayName = 'Lightbox';
