import type { BoardSlug, PostNo, Thread, ThreadID } from '@bot-2ch/domain/model';
import { useQuery } from '@tanstack/react-query';
import { type ReactNode, createContext, use, useCallback, useMemo } from 'react';
import { useApiClient } from '../api/api-context';
import type { CurrentTopics } from '../api/client';
import { topicsQueryOptions, viewerQueryOptions } from '../api/queries';
import { useViewPolicy } from '../share/view-policy';
import { DeleteDialog, useDeleteControl } from './delete-control/delete-dialog';
import type { DeleteState, DeleteTarget } from './delete-control/machine';
import { type DeleteWords, postWords, threadWords } from './delete-control/words';
import type { MoveTarget } from './move-control/machine';
import { ThreadMoveDialog, useMoveControl } from './move-control/move-dialog';
import type { TopicTarget } from './topic-control/machine';
import { ThreadTopicDialog, useTopicControl } from './topic-control/topic-dialog';

type TopicAction = { readonly kind: TopicTarget['kind']; readonly open: () => void };

type Requests = { readonly moveThread: () => void; readonly deleteThread: () => void; readonly deletePost: (no: PostNo) => void };

/** `topic` is undefined until the topics are read. */
type Moderation = Requests & { readonly topic: TopicAction | undefined };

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

const useRequests = (threadID: ThreadID, board: BoardSlug | undefined, { move, remove: open }: Openers): Requests | undefined =>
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

/** Whether this thread's topic is to be set or ended, by the topics as read; only asked for where `enabled`. */
const useTopicAction = (threadID: ThreadID, enabled: boolean, open: (target: TopicTarget) => void): TopicAction | undefined => {
  const client = useApiClient();
  // This thread's topic alone: every answer has a new `now`, which would re-render every post's menu.
  const select = useCallback(({ topics }: CurrentTopics) => topics.find((topic) => topic.threadID === threadID)?.id ?? null, [threadID]);
  const { data: topicID } = useQuery({ ...topicsQueryOptions(client), enabled, select });
  return useMemo(() => {
    if (topicID === undefined) return undefined;
    const target: TopicTarget = topicID === null ? { kind: 'set', threadID } : { kind: 'end', topicID };
    return { kind: target.kind, open: () => open(target) };
  }, [topicID, threadID, open]);
};

/** The topic dialog, and the admin's requests with the topic item among them. */
const useTopicRequests = (threadID: ThreadID, requests: Requests | undefined) => {
  const control = useTopicControl();
  const { dispatch } = control;
  const open = useCallback((target: TopicTarget) => dispatch({ kind: 'open', target }), [dispatch]);
  const topic = useTopicAction(threadID, requests !== undefined, open);
  const moderation = useMemo(() => (requests === undefined ? undefined : { ...requests, topic }), [requests, topic]);
  return { control, moderation };
};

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
  const topical = useTopicRequests(threadID, isAdmin && thread?.state.kind !== 'deleted' ? requests : undefined);
  const no = postOf(state);
  const words = useWords(thread, no);
  return (
    <ModerationContext value={topical.moderation}>
      {children}
      <DeleteDialog control={control} words={words} />
      <ThreadMoveDialog control={moving} title={thread?.title ?? ''} />
      <ThreadTopicDialog control={topical.control} />
    </ModerationContext>
  );
};
