import type { ThreadID } from '@bot-2ch/domain/model';
import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { type ReactNode, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Dialog, DialogTrigger, Heading, Modal, ModalOverlay } from 'react-aria-components';
import { GlobeIcon, GlobeOffIcon, LinkIcon } from '../../../components/icon';
import { IconButton } from '../../../components/icon-button';
import { useApiClient } from '../../api/api-context';
import type { ApiClient } from '../../api/client';
import { publishThreadShare, revokeThreadShare } from '../../api/client';
import { threadShareQueryOptions } from '../../api/queries';
import { useReportLink } from '../link-notice';
import { browserLinkDeps, copyLink, copyPromised } from '../share';
import { initialShareControl, shareControlFrom } from './machine';
import type { ShareControlEvent, ShareControlState } from './machine';
import { createShareControl } from './run';
import type { ShareControlDeps } from './run';
import * as styles from './styles.css';

/** What the header shows: nothing (loading, no share host, the status unknown), the publish button, or the public link's controls. */
type Mode = 'hidden' | 'private' | 'public';

// oxlint-disable-next-line complexity -- one case label per state kind
const modeOf = (state: ShareControlState): Mode => {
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
const urlOf = (state: ShareControlState): string | undefined => {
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
 */
const requestsOf = (client: ApiClient, queryClient: QueryClient, threadID: ThreadID, report: Report): ShareControlDeps => {
  const options = threadShareQueryOptions(client, threadID);
  const { queryKey } = options;
  return {
    load: async () => queryClient.fetchQuery(options),
    check: async () => queryClient.fetchQuery(options),
    publish: async () => {
      const share = await publishThreadShare(client, threadID);
      await queryClient.cancelQueries({ queryKey }, { revert: false });
      queryClient.setQueryData(queryKey, share);
      return share;
    },
    revoke: async (url) => {
      // Before the request too: if its answer is lost, the next read must not join one that left before it.
      await queryClient.cancelQueries({ queryKey }, { revert: false });
      await revokeThreadShare(client, threadID, url);
      // Removing cancels a read still out, which left before the answer.
      queryClient.removeQueries({ queryKey });
    },
    copy: async (url) => copyPromised(browserLinkDeps(), url),
    report,
  };
};

/** The cached status (the route loader's read), so the server HTML has the buttons; idle when that read failed or never ran. */
const startOf = (client: ApiClient, queryClient: QueryClient, threadID: ThreadID): ShareControlState => {
  const read = queryClient.getQueryState(threadShareQueryOptions(client, threadID).queryKey);
  return read?.status === 'success' ? shareControlFrom(read.data?.url ?? null) : initialShareControl;
};

/** The thread's public link automaton, with the three requests bound to the thread, and the notice its publish reports to. Key the caller by the thread. */
export const useShareControl = (threadID: ThreadID): ShareControl => {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const report = useReportLink();
  const [driver] = useState(() => createShareControl(requestsOf(client, queryClient, threadID, report), startOf(client, queryClient, threadID)));
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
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

/** A globe and 公開中 beside the title while the thread has a live public link, centred on the title's first line. */
export const PublishBadge = ({ state }: { readonly state: ShareControlState }) =>
  modeOf(state) === 'public' ? (
    <span className={styles.badgeRoot}>
      <span className={styles.badge}>
        <GlobeIcon size="sm" />
        公開中
      </span>
    </span>
  ) : null;

type FocusAcrossModes = {
  readonly primary: RefObject<HTMLButtonElement | null>;
  /** The element around one mode's buttons. */
  readonly buttons: RefObject<HTMLDivElement | null>;
  /** Notes whether those buttons have the focus; called just before they are replaced. */
  readonly onReplace: () => void;
};

/** The control that had focus is replaced by the other mode's: hand the focus to the new one. After a check nobody pressed, only if a replaced button had it. */
const useFocusAcrossModes = (mode: Mode, isChecking: boolean): FocusAcrossModes => {
  const primary = useRef<HTMLButtonElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  const hadFocus = useRef(false);
  const onReplace = useCallback(() => {
    hadFocus.current = buttons.current?.contains(document.activeElement) ?? false;
  }, []);
  const previous = useRef({ mode, isChecking });
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: imperative DOM focus, for when the button that had it (外部に公開 or the dialog's) is gone
    const from = previous.current;
    previous.current = { mode, isChecking };
    if (from.mode === 'hidden' || from.mode === mode || (from.isChecking && !hadFocus.current)) return;
    if (document.activeElement === document.body) primary.current?.focus();
  }, [mode, isChecking]);
  return { primary, buttons, onReplace };
};

type ModeButtonsProps = Pick<FocusAcrossModes, 'onReplace'> & { readonly children: ReactNode };

/** One mode's buttons; key it by the mode. */
const ModeButtons = ({ onReplace, children }: ModeButtonsProps) => {
  // USEEFFECT_JUSTIFICATION: imperative DOM focus; this cleanup is the last moment the replaced button is still in the document
  useLayoutEffect(() => onReplace, [onReplace]);
  return children;
};

const PUBLISH_FAILED = '公開できませんでした。もう一度押してください';
const REVOKE_FAILED = '公開をやめられませんでした。もう一度押してください';

type ModeProps = { readonly state: ShareControlState; readonly dispatch: (event: ShareControlEvent) => void; readonly primary: RefObject<HTMLButtonElement | null> };

const PrivateActions = ({ state, dispatch, primary }: ModeProps) => {
  const handlePublish = useCallback(() => dispatch({ kind: 'pressed', button: 'publish' }), [dispatch]);
  return (
    <>
      <IconButton ref={primary} label="外部に公開" onPress={handlePublish} isPending={state.kind === 'publishing' || state.kind === 'refreshing'}>
        <GlobeIcon />
      </IconButton>
      {state.kind === 'failed' ? (
        <p role="alert" className={styles.error}>
          {PUBLISH_FAILED}
        </p>
      ) : null}
    </>
  );
};

/** Which thread the buttons are for, where a page shows several. */
type ListedThread = { readonly title: string; readonly titleID: string };

type CopyButtonProps = { readonly url: string; readonly primary?: RefObject<HTMLButtonElement | null>; readonly thread?: ListedThread };

const CopyButton = ({ url, primary, thread }: CopyButtonProps) => {
  const report = useReportLink();
  // Nothing is awaited before writeText: it needs the press's user activation.
  const handlePress = useCallback(async () => {
    report(await copyLink(browserLinkDeps(), url));
  }, [report, url]);
  return (
    <IconButton ref={primary} label="公開URLをコピー" aria-describedby={thread?.titleID} onPress={handlePress}>
      <LinkIcon />
    </IconButton>
  );
};

const RevokeDialog = ({ state, dispatch, thread }: ShareControl & { readonly thread?: ListedThread }) => {
  const isPending = state.kind === 'revoking';
  const handleOpenChange = useCallback((isOpen: boolean) => dispatch(isOpen ? { kind: 'pressed', button: 'revoke' } : { kind: 'pressed', button: 'cancel' }), [dispatch]);
  const handleCancel = useCallback(() => dispatch({ kind: 'pressed', button: 'cancel' }), [dispatch]);
  const handleConfirm = useCallback(() => dispatch({ kind: 'pressed', button: 'confirm' }), [dispatch]);
  return (
    <DialogTrigger isOpen={isDialogOpen(state)} onOpenChange={handleOpenChange}>
      <IconButton label="公開をやめる" aria-describedby={thread?.titleID}>
        <GlobeOffIcon />
      </IconButton>
      <ModalOverlay className={styles.overlay} isDismissable={!isPending} isKeyboardDismissDisabled={isPending}>
        <Modal className={styles.modal}>
          <Dialog role="alertdialog" className={styles.dialog}>
            <Heading slot="title" className={styles.dialogTitle}>
              {thread === undefined ? '公開をやめますか' : `「${thread.title}」の公開をやめますか`}
            </Heading>
            <p className={styles.description}>公開をやめると、この URL は二度と開けなくなります。もう一度公開すると新しい URL になります。</p>
            {state.kind === 'failed' ? (
              <p role="alert" className={styles.dialogError}>
                {REVOKE_FAILED}
              </p>
            ) : null}
            <div className={styles.dialogActions}>
              {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- an irreversible confirmation focuses the least destructive action (WAI-ARIA APG alertdialog) */}
              <Button className={styles.cancel} onPress={handleCancel} isDisabled={isPending} autoFocus>
                キャンセル
              </Button>
              <Button className={styles.confirm} onPress={handleConfirm} isPending={isPending}>
                公開をやめる
              </Button>
            </div>
          </Dialog>
        </Modal>
      </ModalOverlay>
    </DialogTrigger>
  );
};

export type PublicActionsProps = ShareControl & Pick<CopyButtonProps, 'primary' | 'thread'>;

/** 公開URLをコピー and 公開をやめる (behind a confirm); nothing in a state without a link. */
export const PublicActions = ({ state, dispatch, primary, thread }: PublicActionsProps) => {
  const url = urlOf(state);
  if (url === undefined) return null;
  return (
    <div className={styles.buttonsRoot}>
      <CopyButton url={url} primary={primary} thread={thread} />
      <RevokeDialog state={state} dispatch={dispatch} thread={thread} />
    </div>
  );
};

/** 外部に公開 (which also copies the public URL), or 公開URLをコピー and 公開をやめる (behind a confirm); nothing until the status is read or without a share host. */
export const PublishActions = ({ state, dispatch }: ShareControl) => {
  const mode = modeOf(state);
  const { primary, buttons, onReplace } = useFocusAcrossModes(mode, state.kind === 'checking');
  if (mode === 'hidden') return null;
  return (
    <div ref={buttons} className={styles.root}>
      <ModeButtons key={mode} onReplace={onReplace}>
        {mode === 'private' ? <PrivateActions state={state} dispatch={dispatch} primary={primary} /> : <PublicActions state={state} dispatch={dispatch} primary={primary} />}
      </ModeButtons>
    </div>
  );
};
