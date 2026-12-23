import type { DeletedPosts } from '@bot-2ch/domain/thread-digest';

const countOf = ({ deletedNos, deletedOmitted }: DeletedPosts): number => deletedNos.length + deletedOmitted;

/** The later of two reads of one version, whichever that was: a deleted post never comes back, so it counts at least as many. */
export const deletedSince = (row: DeletedPosts, text: DeletedPosts): DeletedPosts => (countOf(row) >= countOf(text) ? row : text);
