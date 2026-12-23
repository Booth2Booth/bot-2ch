import type { DigestStatus } from '@bot-2ch/domain/thread-digest';

/** Posts after the covered ones: what the digest was read with, or more once the page has followed newer posts (`end`). */
export const newerPosts = ({ coversTo, behind }: Pick<DigestStatus, 'coversTo' | 'behind'>, end: number): number => Math.max(behind, end - coversTo);
