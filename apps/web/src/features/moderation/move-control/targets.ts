import type { BoardSlug } from '@bot-2ch/domain/model';
import type { QueryClient } from '@tanstack/react-query';
import { type ApiClient, moveThread } from '../../api/client';
import { boardQueryKey } from '../../api/queries';
import { BOARD_ACTIVITY_KEY, HOT_KEY } from '../../api/social';
import { sharesKey } from '../../share/cache';
import { type ThreadPostsData, relocateThread, threadPostsKey } from '../../thread/cache';
import type { Move } from './machine';
import { type BoardActivities, boardLabel } from './words';

// What moving a thread means outside the dialog: where it can go, the request, and the caches.

export const optionsOf = (activities: BoardActivities | undefined, from: BoardSlug): readonly { readonly id: BoardSlug; readonly label: string }[] =>
  (activities ?? []).filter(({ board }) => board.slug !== from).map(({ board }) => ({ id: board.slug, label: boardLabel(board) }));

export const sendMove = async (client: ApiClient, { threadID, to, reason }: Move): Promise<void> => moveThread(client, threadID, to, reason);

export const relocate = (cache: QueryClient, { threadID, from, to }: Move): void => {
  const boards = [boardQueryKey(from), boardQueryKey(to)];
  // Dropped, not stale, so neither board draws its old rows. A list on screen stays: its board room fixes it.
  for (const key of boards) cache.removeQueries({ queryKey: [...key, 'threads'], type: 'inactive' });
  // Everything else that names a thread's board, read again where it is next shown.
  for (const queryKey of [...boards, HOT_KEY, BOARD_ACTIVITY_KEY, sharesKey, ['search'], ['trip']]) void cache.invalidateQueries({ queryKey, refetchType: 'none' });
  cache.setQueryData<ThreadPostsData>(threadPostsKey(threadID), (data) => (data === undefined ? data : relocateThread(data, to)));
};
