import type { BoardSlug, PostNo, Thread, ThreadID } from '@bot-2ch/domain/model';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, createContext, use, useCallback, useMemo } from 'react';
import { useApiClient } from '../api/api-context';
import { viewerQueryOptions } from '../api/queries';
import { useViewPolicy } from '../share/view-policy';
import { DeleteDialog, useDeleteControl } from './delete-control/delete-dialog';
import type { DeleteState, DeleteTarget } from './delete-control/machine';
import { type DeleteWords, postWords, threadWords } from './delete-control/words';
import type { MoveTarget } from './move-control/machine';
import { ThreadMoveDialog, useMoveControl } from './move-control/move-dialog';

type Moderation = { readonly moveThread: () => void; readonly deleteThread: () => void; readonly deletePost: (no: PostNo) => void };

const ModerationContext = createContext<Moderation | undefined>(undefined);

/** Opens the admin dialogs of the thread page; undefined for a reader who is not an admin, and on the share page. */
export const useModeration = (): Moderation | undefined => use(ModerationContext);

const targetOf = (state: DeleteState): DeleteTarget | undefined => {
  switch (state.kind) {
    case 'confirming':
    case 'submitting':
    case 'failed':
      return state.target;
    case 'done':
      return state.deletion.target;
    case 'idle':
    case 'detached':
      return undefined;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

/** The post the dialog asks about; none for the thread itself. */
const postOf = (state: DeleteState): PostNo | undefined => {
  const target = targetOf(state);
  return target?.kind === 'post' ? target.no : undefined;
};

type Props = { readonly threadID: ThreadID; readonly thread: Thread | undefined; readonly children: ReactNode };

const useIsAdmin = (): boolean => {
  const client = useApiClient();
  const { adminControls } = useViewPolicy();
  const { data } = useQuery({ ...viewerQueryOptions(client), enabled: adminControls });
  return adminControls && data?.admin === true;
};

const useWords = (thread: Thread | undefined, no: PostNo | undefined): DeleteWords => {
  const { title = '', postCount = 0 } = thread ?? {};
  return useMemo(() => (no === undefined ? threadWords(title, postCount) : postWords(no)), [title, postCount, no]);
};

type Openers = { readonly move: (target: MoveTarget) => void; readonly remove: (target: DeleteTarget) => void };

const useRequests = (threadID: ThreadID, board: BoardSlug | undefined, { move, remove: open }: Openers): Moderation | undefined =>
  useMemo(
    () =>
      board === undefined
        ? undefined
        : {
            moveThread: () => move({ threadID, from: board }),
            deleteThread: () => open({ kind: 'thread', threadID, board }),
            deletePost: (no) => open({ kind: 'post', threadID, no }),
          },
    [threadID, board, move, open],
  );

/**
 * An admin's dialogs for the thread and its posts. They stay above the view: the thread may be seen as deleted, or
 * on its new board, before the answer to our own request, and what follows the request still happens.
 */
export const ThreadModeration = ({ threadID, thread, children }: Props) => {
  const control = useDeleteControl();
  const isAdmin = useIsAdmin();
  const { dispatch, state } = control;
  const open = useCallback((target: DeleteTarget) => dispatch({ kind: 'open', target }), [dispatch]);
  const moving = useMoveControl();
  const moveDispatch = moving.dispatch;
  const openMove = useCallback((target: MoveTarget) => moveDispatch({ kind: 'open', target }), [moveDispatch]);
  const openers = useMemo(() => ({ move: openMove, remove: open }), [openMove, open]);
  const requests = useRequests(threadID, thread?.board, openers);
  const no = postOf(state);
  const words = useWords(thread, no);
  return (
    <ModerationContext value={isAdmin && thread?.state.kind !== 'deleted' ? requests : undefined}>
      {children}
      <DeleteDialog control={control} words={words} />
      <ThreadMoveDialog control={moving} title={thread?.title ?? ''} />
    </ModerationContext>
  );
};
