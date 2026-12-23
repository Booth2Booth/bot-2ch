import type { BoardSlug, PostNo, Thread, ThreadID } from '@bot-2ch/domain/model';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, createContext, use, useCallback, useMemo } from 'react';
import { TrashIcon } from '../../components/icon';
import { IconButton } from '../../components/icon-button';
import { useApiClient } from '../api/api-context';
import { viewerQueryOptions } from '../api/queries';
import { useViewPolicy } from '../share/view-policy';
import { DeleteDialog } from './delete-control/delete-dialog';
import type { DeleteState, DeleteTarget } from './delete-control/machine';
import { useDeleteControl } from './delete-control/use-delete-control';
import { type DeleteWords, postWords, threadWords } from './delete-control/words';

type Moderation = { readonly deleteThread: () => void; readonly deletePost: (no: PostNo) => void };

const ModerationContext = createContext<Moderation | undefined>(undefined);

/** Opens the delete dialogs of the thread page; undefined for a reader who is not an admin, and on the share page. */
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

const useRequests = (threadID: ThreadID, board: BoardSlug | undefined, open: (target: DeleteTarget) => void): Moderation | undefined =>
  useMemo(
    () =>
      board === undefined
        ? undefined
        : {
            deleteThread: () => open({ kind: 'thread', threadID, board }),
            deletePost: (no) => open({ kind: 'post', threadID, no }),
          },
    [threadID, board, open],
  );

/**
 * An admin's delete dialog for the thread and its posts. It stays above the view: the room may say the thread is
 * deleted before the answer to our own request, and the move to the board still follows.
 */
export const ThreadModeration = ({ threadID, thread, children }: Props) => {
  const control = useDeleteControl();
  const isAdmin = useIsAdmin();
  const { dispatch, state } = control;
  const open = useCallback((target: DeleteTarget) => dispatch({ kind: 'open', target }), [dispatch]);
  const requests = useRequests(threadID, thread?.board, open);
  const no = postOf(state);
  const words = useWords(thread, no);
  return (
    <ModerationContext value={isAdmin && thread?.state.kind !== 'deleted' ? requests : undefined}>
      {children}
      <DeleteDialog control={control} words={words} />
    </ModerationContext>
  );
};

/** The header's スレを削除, for admins alone. */
export const DeleteThreadButton = () => {
  const moderation = useModeration();
  return moderation === undefined ? null : (
    <IconButton label="スレを削除" onPress={moderation.deleteThread}>
      <TrashIcon />
    </IconButton>
  );
};
