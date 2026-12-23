import type { PostNo, ThreadID } from './model';

/** How a post names a post of another thread: the end of its URL (`/<board>/<thread id>#res-N`), whatever the host. */
export const postLinkOf = (threadID: ThreadID, no: PostNo): string => `${threadID}#res-${no}`;
