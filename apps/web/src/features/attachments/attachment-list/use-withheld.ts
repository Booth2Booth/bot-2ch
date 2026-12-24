import type { AttachmentID } from '@bot-2ch/domain/model';
import { useCallback } from 'react';
import { useViewPolicy } from '../../share/view-policy';

export type OnWithheld = (id: AttachmentID) => void;

const isMissing = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(url, { method: 'HEAD' })).status === 404;
  } catch {
    return false;
  }
};

const hasFailed = (media: HTMLImageElement | HTMLVideoElement): boolean => ('naturalWidth' in media ? media.complete && media.naturalWidth === 0 : (media.error ?? null) !== null);

/**
 * Tells when the host of this page withholds an image or a video. Loading also fails without a network, and a player for
 * a codec the browser lacks, so a failure is only a reason to ask the host.
 */
export const useWithheld = (id: AttachmentID, onWithheld: OnWithheld) => {
  const { fileURL, mayWithhold } = useViewPolicy();
  const url = fileURL(id);

  const handleError = useCallback(async () => {
    if (mayWithhold && (await isMissing(url))) onWithheld(id);
  }, [mayWithhold, url, id, onWithheld]);

  /** What the server's HTML shows can fail before anything here listens. */
  const mediaRef = useCallback(
    (media: HTMLImageElement | HTMLVideoElement | null) => {
      if (media !== null && hasFailed(media)) void handleError();
    },
    [handleError],
  );

  return { url, handleError, mediaRef };
};
