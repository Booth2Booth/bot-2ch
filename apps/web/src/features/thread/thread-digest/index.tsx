import type { ThreadID } from '@bot-2ch/domain/model';
import type { DeletedPosts, DigestStatus } from '@bot-2ch/domain/thread-digest';
import { Badge } from '@bot-2ch/ui/badge';
import { useQuery, useQueryClient, useQueryErrorResetBoundary, useSuspenseQuery } from '@tanstack/react-query';
import { Fragment, type PointerEvent, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Button, Disclosure, DisclosurePanel, Link, type PressEvent } from 'react-aria-components';
import { flushSync } from 'react-dom';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { useApiClient } from '../../api/api-context';
import { refusedWords } from '../../api/query-client';
import { isDigestGone, threadDigestQueryOptions, threadDigestTextQueryOptions } from '../../api/thread-digest';
import { formatDayTime, formatPostedAt, isoOf, noRange } from '../../format';
import { MAX_PREVIEW_CHARS } from '../../markdown/highlight/budget';
import { PostMarkdown } from '../../markdown/post-markdown';
import { postElementID } from '../../markdown/reply-anchor';
import { ReplyAnchor, opensElsewhere, usePushPostHash } from '../reply-anchor';
import { useJumpToPost } from '../thread-context';
import { deletedSince } from './deleted-since';
import { type DigestView, viewOf } from './digest-view';
import { newerPosts } from './newer-posts';
import { type OpeningEvent, type OpeningState, fx, initialOpening, transition } from './opening';
import * as styles from './styles.css';

const NO_ATTACHMENTS: readonly never[] = [];

const DeletedLine = ({ deletedNos, deletedOmitted }: DeletedPosts) =>
  deletedNos.length === 0 ? null : (
    <p className={styles.deleted}>
      要約の後に消えたレス:
      {deletedNos.map((no) => (
        <Fragment key={no}>
          {' '}
          <ReplyAnchor no={no}>&gt;&gt;{no}</ReplyAnchor>
        </Fragment>
      ))}
      {deletedOmitted > 0 ? ` ほか ${deletedOmitted} 件` : null}
    </p>
  );

type TextProps = { readonly status: DigestStatus; readonly onGrow: () => void };

const DigestText = ({ status, onGrow }: TextProps) => {
  const client = useApiClient();
  const { data: digest } = useSuspenseQuery(threadDigestTextQueryOptions(client, status.threadID, status.version));
  useLayoutEffect(() => {
    // USEEFFECT_JUSTIFICATION: the text has just changed the height above the posts; the view's place is an imperative measurement of the DOM
    onGrow();
  }, [onGrow, digest]);
  return (
    <>
      <DeletedLine {...deletedSince(status, digest)} />
      <PostMarkdown markdown={digest.body} attachments={NO_ATTACHMENTS} anchor={ReplyAnchor} highlightChars={MAX_PREVIEW_CHARS} allowUIFences={false} />
    </>
  );
};

const READING = '要約を読み込んでいます…';

const TextSkeleton = () => <p className={styles.status}>{READING}</p>;

const RemovedText = () => (
  <p role="alert" className={styles.status}>
    この要約は削除されました。
  </p>
);

const TextError = ({ error, resetErrorBoundary }: FallbackProps) => {
  const refused = refusedWords(error);
  if (isDigestGone(error)) return <RemovedText />;
  return (
    <div role="alert" className={styles.failure}>
      <p className={styles.status}>要約を読み込めませんでした。</p>
      {refused === undefined ? null : <p className={styles.status}>{refused}</p>}
      <Button className={styles.retry} onPress={resetErrorBoundary}>
        もう一度読む
      </Button>
    </div>
  );
};

/** To the first post the digest leaves out; the line stays when there is none yet, so the first arrival moves nothing. */
const ReadOn = ({ no, hasNewer }: { readonly no: number; readonly hasNewer: boolean }) => {
  const jumpToPost = useJumpToPost();
  const pushPostHash = usePushPostHash();
  const handlePress = useCallback(
    (event: PressEvent) => {
      if (opensElsewhere(event)) return;
      pushPostHash(no);
      jumpToPost(no);
    },
    [no, pushPostHash, jumpToPost],
  );
  if (!hasNewer) return <p className={styles.upToDate}>この後のレスはまだありません</p>;
  return (
    <Link className={styles.readOn} href={`#${postElementID(no)}`} onPress={handlePress}>
      &gt;&gt;{no} から読む
    </Link>
  );
};

type PanelTextProps = { readonly view: DigestView; readonly onRetry: () => void; readonly onGrow: () => void };

const PanelText = ({ view, onRetry, onGrow }: PanelTextProps) => {
  const { reset } = useQueryErrorResetBoundary();
  const handleReset = useCallback(() => {
    reset();
    onRetry();
  }, [reset, onRetry]);
  switch (view.kind) {
    case 'removed':
      return <RemovedText />;
    case 'text':
      return (
        <ErrorBoundary FallbackComponent={TextError} onReset={handleReset}>
          <Suspense fallback={<TextSkeleton />}>
            <DigestText status={view.status} onGrow={onGrow} />
          </Suspense>
        </ErrorBoundary>
      );
    default: {
      const _exhaustive: never = view;
      return _exhaustive;
    }
  }
};

type PanelProps = {
  readonly view: DigestView;
  /** The text, its removal or a failure is known, so the panel opens at the height of that. */
  readonly isSettled: boolean;
  readonly coversTo: number;
  readonly newer: number;
  readonly onGrow: () => void;
};

/** Mounted on opening and gone on closing (react-aria keeps a folded panel in the DOM): what it shows is settled for that time. */
const DigestPanel = ({ view, isSettled, coversTo, newer, onGrow }: PanelProps) => {
  const [opened] = useState(view);
  // Once the panel has stood on the skeleton it keeps that height, so that nothing moves up under the reader.
  const [isReserved, setIsReserved] = useState(!isSettled);
  const handleRetry = useCallback(() => setIsReserved(true), []);
  useLayoutEffect(() => {
    // USEEFFECT_JUSTIFICATION: a retry has just reserved height above the posts; the view's place is an imperative measurement of the DOM
    if (isReserved) onGrow();
  }, [isReserved, onGrow]);
  return (
    <div className={styles.panel}>
      <div className={styles.text} data-reserved={isReserved || undefined}>
        <PanelText view={opened} onRetry={handleRetry} onGrow={onGrow} />
      </div>
      <ReadOn no={coversTo + 1} hasNewer={newer > 0} />
    </div>
  );
};

/** `now` is when the digest was read, so the server and the browser print the same time. */
const Facts = ({ digest, newer, now }: { readonly digest: DigestStatus; readonly newer: number; readonly now: number }) => (
  <span className={styles.facts}>
    <span className={styles.headline}>
      <span className={styles.range}>要約 &gt;&gt;{noRange(1, digest.coversTo)}</span>
      <span>
        <Badge>
          <span className={styles.spoken}>その後 </span>
          <span className={styles.count}>{`+${newer} 件`}</span>
        </Badge>
      </span>
    </span>
    <span className={styles.byline}>
      <span className={styles.name}>{digest.author.name}</span>
      <span className={styles.trip}>◆{digest.author.trip}</span>
      <time className={styles.time} dateTime={isoOf(digest.createdAt)} title={formatPostedAt(digest.createdAt)}>
        ・{formatDayTime(digest.createdAt, now)}
      </time>
    </span>
  </span>
);

/** Said and drawn on the row itself while the panel stays shut; neither changes its size. */
const Busy = ({ isBusy }: { readonly isBusy: boolean }) => (
  <>
    {isBusy ? <span className={styles.busy} aria-hidden="true" /> : null}
    <output className={styles.spoken} aria-live="polite">
      {isBusy ? READING : null}
    </output>
  </>
);

/** Runs what the state asks for while it lasts: leaving it (a second press, the end of the wait, unmount) stops the timer. */
const useOpeningEffects = (state: OpeningState, read: () => Promise<void>, dispatch: (event: OpeningEvent) => void): void => {
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: a timer and a read are external to React and end with the state that started them
    const ended = new AbortController();
    const readToEnd = async (): Promise<void> => {
      // prefetchQuery resolves on a failure too; the panel shows it.
      await read();
      if (!ended.signal.aborted) dispatch({ kind: 'readEnded' });
    };
    const run = (effect: ReturnType<typeof fx>[number]): void => {
      switch (effect.kind) {
        case 'read':
          void readToEnd();
          return;
        case 'wait': {
          const timer = setTimeout(() => dispatch({ kind: 'waitedLongEnough' }), effect.ms);
          ended.signal.addEventListener('abort', () => clearTimeout(timer));
          return;
        }
        default: {
          const _exhaustive: never = effect;
          return _exhaustive;
        }
      }
    };
    for (const effect of fx(state)) run(effect);
    return () => ended.abort();
  }, [state, read, dispatch]);
};

/** The text of the version in the row: `read` for a press, `readAhead` for the first sign that one may come. */
const useDigestRead = ({ threadID, version }: DigestStatus) => {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const options = useMemo(() => threadDigestTextQueryOptions(client, threadID, version), [client, threadID, version]);
  const isAnswered = useCallback(() => {
    const state = queryClient.getQueryState(options.queryKey);
    return state?.data !== undefined || isDigestGone(state?.error);
  }, [queryClient, options]);
  const isSettled = useCallback(() => {
    const status = queryClient.getQueryState(options.queryKey)?.status;
    return status === 'success' || status === 'error';
  }, [queryClient, options]);
  const read = useCallback(async () => queryClient.prefetchQuery(options), [queryClient, options]);
  const readAhead = useCallback(() => {
    // A read that failed waits for a press: the pointer moves many times.
    if (queryClient.getQueryState(options.queryKey) === undefined) void read();
  }, [queryClient, options, read]);
  return { isAnswered, isSettled, read, readAhead };
};

type RowProps = {
  readonly digest: DigestStatus;
  /** The last read of the thread's current digest. */
  readonly latest: DigestStatus | null | undefined;
  readonly now: number;
  readonly end: number;
  readonly onGrow: () => void;
};

const DigestRow = ({ digest, latest, now, end, onGrow }: RowProps) => {
  const section = useRef<HTMLElement>(null);
  const [state, send] = useReducer(transition, initialOpening);
  const view = viewOf(digest, latest);
  const { isAnswered, isSettled, read, readAhead } = useDigestRead(digest);
  const newer = newerPosts(digest, end);
  // Growth below a row in view is the reader's own; with the row above the viewport the view still holds the posts.
  const handleGrow = useCallback(() => {
    if ((section.current?.getBoundingClientRect().top ?? 0) >= 0) onGrow();
  }, [onGrow]);
  const dispatch = useCallback(
    (event: OpeningEvent) => {
      flushSync(() => send(event));
      handleGrow();
    },
    [handleGrow],
  );
  useOpeningEffects(state, read, dispatch);
  const isRemoved = view.kind === 'removed';
  const handlePress = useCallback(() => dispatch({ kind: 'pressed', isReady: isRemoved || isAnswered() }), [dispatch, isRemoved, isAnswered]);
  // A page scrolled under a still mouse also fires pointer events, without movement: that reader only passes by.
  const handlePointerMove = useCallback(
    (event: PointerEvent) => {
      if (event.pointerType !== 'touch' && (event.movementX !== 0 || event.movementY !== 0)) readAhead();
    },
    [readAhead],
  );
  const isExpanded = state.kind === 'open';
  return (
    <section ref={section} className={styles.root} aria-label="要約">
      <Disclosure isExpanded={isExpanded} onExpandedChange={handlePress}>
        <div className={styles.head}>
          <h2>
            <Button slot="trigger" className={styles.trigger} onPointerMove={handlePointerMove} onPressStart={readAhead} onFocus={readAhead}>
              <span className={styles.arrow} />
              <Facts digest={digest} newer={newer} now={now} />
            </Button>
          </h2>
          <Busy isBusy={state.kind === 'waiting'} />
        </div>
        <DisclosurePanel>{isExpanded ? <DigestPanel view={view} isSettled={isRemoved || isSettled()} coversTo={digest.coversTo} newer={newer} onGrow={handleGrow} /> : null}</DisclosurePanel>
      </Disclosure>
    </section>
  );
};

type ThreadDigestProps = {
  readonly threadID: ThreadID;
  /** The thread's newest post no the page knows. */
  readonly end: number;
  /** The row or its text changed its height at the reader's press: the view must not scroll to make up for it. */
  readonly onGrow: () => void;
};

/**
 * The thread's digest, folded (#117). Only the route loader reads it, so it never fails the page. A cached thread is drawn
 * before its loader has read again: the row keeps what it was first drawn with, so nothing comes in above the posts.
 */
export const ThreadDigest = ({ threadID, end, onGrow }: ThreadDigestProps) => {
  const client = useApiClient();
  const { data: latest, dataUpdatedAt } = useQuery({ ...threadDigestQueryOptions(client, threadID), enabled: false });
  const [first] = useState(() => ({ digest: latest, readAt: dataUpdatedAt }));
  if (first.digest == null) return null;
  return <DigestRow digest={first.digest} latest={latest} now={first.readAt} end={end} onGrow={onGrow} />;
};
