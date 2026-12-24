import type { ThreadID } from '@bot-2ch/domain/model';
import { Button } from '@bot-2ch/ui/button';
import * as dialog from '@bot-2ch/ui/dialog';
import { IconButton, iconButtonRow } from '@bot-2ch/ui/icon-button';
import { IconMenu, IconMenuItem } from '@bot-2ch/ui/icon-menu';
import { GlobeIcon, GlobeOffIcon, LinkIcon } from '@bot-2ch/ui/icons';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Dialog, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { useApiClient } from '../../api/api-context';
import type { ApiClient } from '../../api/client';
import { publishThreadShare, revokeThreadShare } from '../../api/client';
import { threadShareQueryOptions } from '../../api/queries';
import { isWaitingOut } from '../../api/query-client';
import { outdateShares } from '../../share/cache';
import { useReportLink } from '../link-notice';
import { browserLinkDeps, copyLink, copyPromised } from '../share';
import { initialShareControl, shareControlFrom } from './machine';
import type { ShareControlEvent, ShareControlState, WriteLeft } from './machine';
import { createShareControl } from './run';
import type { ShareControlDeps } from './run';
import { cx } from '#styled/css';
import * as styles from './styles.css';
import { publishFailureWords, revokeFailureWords } from './words';
import { onShareWritten, writeShare } from './writes';

/** What the header shows: nothing (loading, no share host, the status unknown), 外部に公開, or the public link's controls. */
type Mode = 'hidden' | 'private' | 'public';

// oxlint-disable-next-line complexity -- one case label per state kind
export const modeOf = (state: ShareControlState): Mode => {
  switch (state.kind) {
    case 'idle':
    case 'loading':
    case 'unavailable':
    case 'unknown':
      return 'hidden';
    case 'private':
    case 'publishing':
    case 'refreshing':
      return 'private';
    case 'public':
    case 'confirming':
    case 'revoking':
      return 'public';
    case 'checking':
      return state.url === null ? 'private' : 'public';
    case 'failed':
      return state.retry.kind === 'publish' ? 'private' : 'public';
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

// oxlint-disable-next-line complexity -- one case label per state kind
export const urlOf = (state: ShareControlState): string | undefined => {
  switch (state.kind) {
    case 'public':
    case 'confirming':
    case 'revoking':
      return state.url;
    case 'checking':
      return state.url ?? undefined;
    case 'failed':
      return state.retry.kind === 'revoke' ? state.retry.url : undefined;
    case 'idle':
    case 'loading':
    case 'unavailable':
    case 'unknown':
    case 'private':
    case 'publishing':
    case 'refreshing':
      return undefined;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

const isDialogOpen = (state: ShareControlState): boolean => state.kind === 'confirming' || state.kind === 'revoking' || (state.kind === 'failed' && state.retry.kind === 'revoke');

export type ShareControl = { readonly state: ShareControlState; readonly dispatch: (event: ShareControlEvent) => void };

type Report = ShareControlDeps['report'];

/**
 * The requests of one thread, which keep its cached status true for the next visit: a publish answers it, and a revoke
 * leaves it unknown (another reader may have published since). Either way an older read still out is dropped: it rejects,
 * where the default revert would resolve it with the old data, and a control still waiting for it reads again.
 * They are dropped before the request too, and when it fails: the read behind the failure must not join one that left before it.
 */
const requestsOf = (client: ApiClient, queryClient: QueryClient, threadID: ThreadID, report: Report): ShareControlDeps => {
  const options = threadShareQueryOptions(client, threadID);
  const { queryKey } = options;
  const dropReads = async () => queryClient.cancelQueries({ queryKey }, { revert: false });
  const write = async <T,>(send: (signal: AbortSignal) => Promise<T>, ends?: string): Promise<T> =>
    writeShare(
      queryClient,
      threadID,
      async (signal) => {
        await dropReads();
        try {
          return await send(signal);
        } catch (error) {
          // A control of an earlier visit sends its dropped read again at once: that one may have left before the request.
          await dropReads();
          throw error;
        }
      },
      ends,
    );
  /** Every trigger (mount, focus, a write that is over) reads through here: until Retry-After it fails without a request, and the next focus tries again. */
  const read = async () => {
    const last = queryClient.getQueryState(queryKey);
    if (last?.error && isWaitingOut({ state: last })) throw last.error;
    return queryClient.fetchQuery(options);
  };
  return {
    load: read,
    check: read,
    publish: async () =>
      write(async (signal) => {
        const share = await publishThreadShare(client, threadID, signal);
        await dropReads();
        queryClient.setQueryData(queryKey, share);
        return share;
      }),
    revoke: async (url) =>
      write(async (signal) => {
        await revokeThreadShare(client, threadID, url, signal);
        // Removing cancels a read still out, which left before the answer.
        queryClient.removeQueries({ queryKey });
      }, url),
    copy: async (url) => copyPromised(browserLinkDeps(), url),
    report,
  };
};

/** The requests of the thread page, whose writes the published list has not seen; they end after the page is left, too. */
const pageRequestsOf = (client: ApiClient, queryClient: QueryClient, threadID: ThreadID, report: Report): ShareControlDeps => {
  const requests = requestsOf(client, queryClient, threadID, report);
  const outdating = async <T,>(written: Promise<T>): Promise<T> => {
    try {
      return await written;
    } finally {
      outdateShares(queryClient);
    }
  };
  return { ...requests, publish: async () => outdating(requests.publish()), revoke: async (url) => outdating(requests.revoke(url)) };
};

/** The cached status (the route loader's read), so the server HTML has the buttons; idle when that read failed or never ran. */
const startOf = (client: ApiClient, queryClient: QueryClient, threadID: ThreadID): ShareControlState => {
  const read = queryClient.getQueryState(threadShareQueryOptions(client, threadID).queryKey);
  return read?.status === 'success' ? shareControlFrom(read.data?.url ?? null) : initialShareControl;
};

/** An answered revoke names the link it ended; otherwise the cache may hold one (a publish that was answered puts its own there). */
const writeLeft = (ended: string | undefined, cached: string | undefined): WriteLeft => {
  if (ended !== undefined) return { kind: 'ended', url: ended };
  return cached === undefined ? { kind: 'unknown' } : { kind: 'live', url: cached };
};

/** The thread's public link automaton, with the three requests bound to the thread, and the notice its publish reports to. Key the caller by the thread. */
export const useShareControl = (threadID: ThreadID): ShareControl => {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const report = useReportLink();
  const [driver] = useState(() => createShareControl(pageRequestsOf(client, queryClient, threadID, report), startOf(client, queryClient, threadID)));
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
  const { queryKey } = useMemo(() => threadShareQueryOptions(client, threadID), [client, threadID]);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: reads the status in the browser, or checks the cached one, which an earlier visit or a
    // preload may have left; a second `mounted` (StrictMode) sends nothing.
    driver.dispatch({ kind: 'mounted' });
  }, [driver]);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: subscribes to the window's focus (an event source); the automaton decides whether it reads.
    const handleFocus = () => driver.dispatch({ kind: 'focused' });
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, [driver]);
  useEffect(
    // USEEFFECT_JUSTIFICATION: subscribes to the mutation cache (an event source), where a write of an earlier visit ends.
    () => onShareWritten(queryClient, threadID, (ended) => driver.dispatch({ kind: 'written', left: writeLeft(ended, queryClient.getQueryData(queryKey)?.url) })),
    [driver, queryClient, queryKey, threadID],
  );
  return useMemo(() => ({ state, dispatch: driver.dispatch }), [state, driver]);
};

export type PublishedLink = {
  readonly threadID: ThreadID;
  readonly url: string;
  /** Runs once the server has revoked the link, before the automaton hears of it. */
  readonly onRevoked: () => Promise<void>;
  /** Reads whether the link is still live, after a revoke of it got no answer. */
  readonly onCheck: ShareControlDeps['check'];
};

/** The same automaton for a link already read (a row of the published list): it reads no status of its own. Key the caller by the url. */
export const usePublishedControl = ({ threadID, url, onRevoked, onCheck }: PublishedLink): ShareControl => {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const report = useReportLink();
  const [driver] = useState(() => {
    const requests = requestsOf(client, queryClient, threadID, report);
    const revoke = async (shown: string): Promise<void> => {
      await requests.revoke(shown);
      await onRevoked();
    };
    // The list is what is read again, and it shows a newer link as a row of its own: nothing is left to read here.
    return createShareControl({ ...requests, revoke, load: async () => null, check: onCheck }, { kind: 'public', url, copy: 'settled' });
  });
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
  return useMemo(() => ({ state, dispatch: driver.dispatch }), [state, driver]);
};

/** No answer yet: 公開中 and the ⋯ menu may still come, so their places are kept. */
export const isUnread = (state: ShareControlState): boolean => state.kind === 'idle' || state.kind === 'loading';

/** A globe and 公開中 beside the title while the thread has a live public link, centred on the title's first line. */
export const PublishBadge = ({ state }: { readonly state: ShareControlState }) => {
  const isPublic = modeOf(state) === 'public';
  if (!isPublic && !isUnread(state)) return null;
  return (
    <span className={styles.badgeRoot}>
      {isPublic ? (
        <span className={styles.badge}>
          <GlobeIcon />
          公開中
        </span>
      ) : null}
    </span>
  );
};

/** A failed publish, said in the header itself: the menu it was started from has closed. */
export const PublishFailure = ({ state }: { readonly state: ShareControlState }) =>
  state.kind === 'failed' && state.retry.kind === 'publish' ? (
    <p role="alert" className={styles.error}>
      {publishFailureWords(state.reason)}
    </p>
  ) : null;

/** Which thread the controls are for, where a page shows several. */
type ListedThread = { readonly title: string; readonly titleID: string };

/** Copies the public URL and says how it went. Nothing is awaited before writeText: it needs the press's user activation. */
export const useCopyPublicURL = (url: string | undefined): (() => Promise<void>) => {
  const report = useReportLink();
  return useCallback(async () => {
    if (url !== undefined) report(await copyLink(browserLinkDeps(), url));
  }, [report, url]);
};

/** The confirm dialog of 公開をやめる. It stays beside the menu that opens it, whose item is gone by then. */
export const RevokeDialog = ({ state, dispatch, thread }: ShareControl & { readonly thread?: ListedThread }) => {
  const isPending = state.kind === 'revoking';
  const handleCancel = useCallback(() => dispatch({ kind: 'pressed', button: 'cancel' }), [dispatch]);
  const handleOpenChange = useCallback((isOpen: boolean) => !isOpen && handleCancel(), [handleCancel]);
  const handleConfirm = useCallback(() => dispatch({ kind: 'pressed', button: 'confirm' }), [dispatch]);
  return (
    <ModalOverlay className={dialog.modalOverlay} isOpen={isDialogOpen(state)} onOpenChange={handleOpenChange} isDismissable={!isPending} isKeyboardDismissDisabled={isPending}>
      <Modal className={dialog.modal}>
        <Dialog role="alertdialog" className={cx(dialog.modalDialog, dialog.stack)}>
          <Heading slot="title" className={dialog.title}>
            {thread === undefined ? '公開をやめますか' : `「${thread.title}」の公開をやめますか`}
          </Heading>
          <p className={dialog.description}>公開をやめると、この URL は二度と開けなくなります。もう一度公開すると新しい URL になります。</p>
          {state.kind === 'failed' ? (
            <p role="alert" className={dialog.error}>
              {revokeFailureWords(state.reason)}
            </p>
          ) : null}
          <div className={dialog.actions}>
            {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- an irreversible confirmation focuses the least destructive action (WAI-ARIA APG alertdialog) */}
            <Button variant="ghost" onPress={handleCancel} isDisabled={isPending} autoFocus>
              キャンセル
            </Button>
            <Button variant="danger" onPress={handleConfirm} isPending={isPending}>
              公開をやめる
            </Button>
          </div>
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

/** A row of the published list: 公開URLをコピー, and 公開をやめる in its ⋯ menu (behind a confirm); nothing in a state without a link. */
export const PublicActions = ({ state, dispatch, thread }: ShareControl & { readonly thread?: ListedThread }) => {
  const url = urlOf(state);
  const copy = useCopyPublicURL(url);
  const revoke = useCallback(() => dispatch({ kind: 'pressed', button: 'revoke' }), [dispatch]);
  if (url === undefined) return null;
  return (
    <div className={iconButtonRow()}>
      <IconButton aria-label="公開URLをコピー" tooltip="公開URLをコピー" aria-describedby={thread?.titleID} onPress={copy}>
        <LinkIcon />
      </IconButton>
      <IconMenu aria-label="スレの操作" aria-describedby={thread?.titleID}>
        <IconMenuItem label="公開をやめる" icon={<GlobeOffIcon />} onAction={revoke} />
      </IconMenu>
      <RevokeDialog state={state} dispatch={dispatch} thread={thread} />
    </div>
  );
};
