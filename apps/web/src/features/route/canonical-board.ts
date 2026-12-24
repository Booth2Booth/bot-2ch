import type { BoardSlug } from '@bot-2ch/domain/model';

type CanonicalBoardDeps = {
  readonly cached: BoardSlug | undefined;
  readonly read: () => Promise<BoardSlug>;
};

/** The board the URL should name, or undefined when `board` is right. A mismatch with the cache is read again first: the cache may be the old one. */
export const canonicalBoard = async ({ cached, read }: CanonicalBoardDeps, board: BoardSlug): Promise<BoardSlug | undefined> => {
  if (cached === board) return undefined;
  const current = await read();
  return current === board ? undefined : current;
};
