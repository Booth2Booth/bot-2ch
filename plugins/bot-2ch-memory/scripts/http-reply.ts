import type { HttpReply } from './platform.ts';

// Not awaited by dropBody: a teed body (a cloned Response) settles its cancel only once every branch is cancelled.
const cancelQuietly = async (reply: HttpReply): Promise<void> => {
  try {
    await reply.body?.cancel();
  } catch {
    // The answer is already decided; the GC frees the stream.
  }
};

/** Cancels the body of an answer dropped unread, so its socket is not left half-read. */
export const dropBody = (reply: HttpReply): void => {
  void cancelQuietly(reply);
};
