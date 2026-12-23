import type { DigestStatus } from '@bot-2ch/domain/thread-digest';

export type DigestView = { readonly kind: 'removed' } | { readonly kind: 'text'; readonly status: DigestStatus };

/** What the row's panel is about: the version the row was drawn with (`held`), judged by the last read of the thread's current one. */
export const viewOf = (held: DigestStatus, latest: DigestStatus | null | undefined): DigestView => {
  if (latest === undefined) return { kind: 'text', status: held };
  // Versions only go up, so an older current one means that an administrator removed this one.
  if (latest === null || latest.version < held.version) return { kind: 'removed' };
  return { kind: 'text', status: latest.version === held.version ? latest : held };
};
