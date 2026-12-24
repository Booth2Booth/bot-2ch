import type { BoardSlug } from '@bot-2ch/domain/model';
import type { QueryClient } from '@tanstack/react-query';
import { type ApiClient, moveThread } from '../../api/client';
import { boardQueryKey } from '../../api/queries';
import { BOARD_ACTIVITY_KEY, HOT_KEY } from '../../api/social';
import { sharesKey } from '../../share/cache';
import { type ThreadPostsData, relocateThread, threadPostsKey } from '../../thread/cache';
import { type Move, type MoveState, canSubmit } from './machine';
import { type BoardActivities, boardLabel } from './words';

// What moving a thread means outside the dialog: where it can go, the request, and the caches.

type Option = { readonly id: BoardSlug; readonly label: string };

/** What the dialog has to choose from, as the read of the board list stands. */
export type Destinations = { readonly kind: 'loading' } | { readonly kind: 'failed' } | { readonly kind: 'none' } | { readonly kind: 'listed'; readonly options: readonly Option[] };

type BoardsQuery = {
  readonly data: BoardActivities | undefined;
  /** Whether a read ended, well or not, since the dialog opened. */
  readonly isFetchedAfterMount: boolean;
};

const offeredOf = (activities: BoardActivities, from: BoardSlug): Destinations => {
  const options = activities.filter(({ board }) => board.slug !== from).map(({ board }) => ({ id: board.slug, label: boardLabel(board) }));
  return options.length === 0 ? { kind: 'none' } : { kind: 'listed', options };
};

/** Boards already read are offered whatever became of a later read. A failure stands while the read is tried again. */
export const destinationsOf = ({ data, isFetchedAfterMount }: BoardsQuery, from: BoardSlug): Destinations => {
  if (data !== undefined) return offeredOf(data, from);
  return isFetchedAfterMount ? { kind: 'failed' } : { kind: 'loading' };
};

/** `submit` moves on, and the chosen board is still among those offered. */
export const submittable = (state: MoveState, destinations: Destinations): boolean => {
  const chosen = 'input' in state ? state.input.to : undefined;
  return canSubmit(state) && destinations.kind === 'listed' && destinations.options.some(({ id }) => id === chosen);
};

export const rereadBoards = (cache: QueryClient): void => {
  void cache.invalidateQueries({ queryKey: BOARD_ACTIVITY_KEY });
};

export const sendMove = async (client: ApiClient, { threadID, to, reason }: Move): Promise<void> => moveThread(client, threadID, to, reason);

export const relocate = (cache: QueryClient, { threadID, from, to }: Move): void => {
  const boards = [boardQueryKey(from), boardQueryKey(to)];
  // Dropped, not stale, so neither board draws its old rows. A list on screen stays: its board room fixes it.
  for (const key of boards) cache.removeQueries({ queryKey: [...key, 'threads'], type: 'inactive' });
  // Everything else that names a thread's board, read again where it is next shown.
  for (const queryKey of [...boards, HOT_KEY, BOARD_ACTIVITY_KEY, sharesKey, ['search'], ['trip']]) void cache.invalidateQueries({ queryKey, refetchType: 'none' });
  cache.setQueryData<ThreadPostsData>(threadPostsKey(threadID), (data) => (data === undefined ? data : relocateThread(data, to)));
};
