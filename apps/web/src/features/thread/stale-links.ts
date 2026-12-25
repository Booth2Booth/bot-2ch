import type { ShownPost, PostNo, PostRef } from '@bot-2ch/domain/model';
import { flattenPosts } from './cache';
import type { ThreadPostsData } from './cache';

// A question and its answer name each other, but a new or a deleted post changes only itself in the cache. These are
// the loaded posts the other end is missing from, or still in: the stream reads them again.

/** The posts of its own thread that a post names as its answers or its questions. */
const linkedHere = ({ threadID, state }: ShownPost): readonly PostNo[] => {
  if (state.kind === 'deleted') return [];
  const answeredBy: readonly PostRef[] = state.question?.kind === 'answered' ? state.question.answeredBy : [];
  return [...answeredBy, ...(state.answers ?? [])].filter((ref) => ref.threadID === threadID).map((ref) => ref.no);
};

/** Loaded posts that a pulled post names and that do not name it back yet. */
export const staleAfterPull = (data: ThreadPostsData, pulled: readonly ShownPost[]): readonly PostNo[] =>
  flattenPosts(data)
    .filter((post) => {
      const shown = linkedHere(post);
      return pulled.some((other) => linkedHere(other).includes(post.no) && !shown.includes(other.no));
    })
    .map((post) => post.no);

/**
 * Loaded posts that still name a post which turned out to be deleted. Only a deletion asks for more reads, and a post
 * is deleted once, so re-reads cannot keep calling each other.
 */
export const staleAfterReread = (data: ThreadPostsData | undefined, read: ShownPost): readonly PostNo[] => {
  if (data === undefined || read.state.kind === 'visible') return [];
  return flattenPosts(data)
    .filter((post) => linkedHere(post).includes(read.no))
    .map((post) => post.no);
};
