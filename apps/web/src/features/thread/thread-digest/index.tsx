import type { PostNo, ThreadID } from '@bot-2ch/domain/model';
import type { DigestStatus } from '@bot-2ch/domain/thread-digest';
import { Badge } from '@bot-2ch/ui/badge';
import { useQuery, useQueryErrorResetBoundary, useSuspenseQuery } from '@tanstack/react-query';
import { Fragment, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Button, Disclosure, DisclosurePanel, Link, type PressEvent } from 'react-aria-components';
import { flushSync } from 'react-dom';
import { ErrorBoundary, type FallbackProps } from 'react-error-boundary';
import { useApiClient } from '../../api/api-context';
import { threadDigestQueryOptions, threadDigestTextQueryOptions } from '../../api/thread-digest';
import { formatDayTime, formatPostedAt, isoOf, noRange } from '../../format';
import { MAX_PREVIEW_CHARS } from '../../markdown/highlight/budget';
import { PostMarkdown } from '../../markdown/post-markdown';
import { postElementID } from '../../markdown/reply-anchor';
import { ReplyAnchor, opensElsewhere, usePushPostHash } from '../reply-anchor';
import { useJumpToPost } from '../thread-context';
import { newerPosts } from './newer-posts';
import * as styles from './styles.css';

const NO_ATTACHMENTS: readonly never[] = [];

const DeletedPosts = ({ nos }: { readonly nos: readonly PostNo[] }) =>
  nos.length === 0 ? null : (
    <p className={styles.deleted}>
      要約の後に消えたレス:
      {nos.map((no) => (
        <Fragment key={no}>
          {' '}
          <ReplyAnchor no={no}>&gt;&gt;{no}</ReplyAnchor>
        </Fragment>
      ))}
    </p>
  );

type TextProps = { readonly threadID: ThreadID; readonly version: number; readonly onGrow: () => void };

const DigestText = ({ threadID, version, onGrow }: TextProps) => {
  const client = useApiClient();
  const { data: digest } = useSuspenseQuery(threadDigestTextQueryOptions(client, threadID, version));
  useLayoutEffect(() => {
    // USEEFFECT_JUSTIFICATION: the text has just changed the height above the posts; the view's place is an imperative measurement of the DOM
    onGrow();
  }, [onGrow, digest]);
  return (
    <>
      <DeletedPosts nos={digest.deletedNos} />
      <PostMarkdown markdown={digest.body} attachments={NO_ATTACHMENTS} anchor={ReplyAnchor} highlightChars={MAX_PREVIEW_CHARS} allowUIFences={false} />
    </>
  );
};

const TextSkeleton = () => <p className={styles.status}>要約を読み込んでいます…</p>;

const TextError = ({ resetErrorBoundary }: FallbackProps) => (
  <div role="alert" className={styles.failure}>
    <p className={styles.status}>要約を読み込めませんでした。</p>
    <Button className={styles.retry} onPress={resetErrorBoundary}>
      もう一度読む
    </Button>
  </div>
);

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

/** Drawn only while open: react-aria keeps a folded panel in the DOM, and the text is read on opening. */
const DigestPanel = ({ digest, newer, onGrow }: { readonly digest: DigestStatus; readonly newer: number; readonly onGrow: () => void }) => {
  const { threadID, version, coversTo } = digest;
  const { reset } = useQueryErrorResetBoundary();
  const resetKeys = useMemo(() => [version], [version]);
  return (
    <div className={styles.panel}>
      <div className={styles.text}>
        <ErrorBoundary FallbackComponent={TextError} onReset={reset} resetKeys={resetKeys}>
          <Suspense fallback={<TextSkeleton />}>
            <DigestText threadID={threadID} version={version} onGrow={onGrow} />
          </Suspense>
        </ErrorBoundary>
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

type RowProps = {
  readonly digest: DigestStatus;
  readonly now: number;
  readonly end: number;
  readonly onGrow: () => void;
};

const DigestRow = ({ digest, now, end, onGrow }: RowProps) => {
  const section = useRef<HTMLElement>(null);
  const [isExpanded, setExpanded] = useState(false);
  const newer = newerPosts(digest, end);
  // Growth below a row in view is the reader's own; with the row above the viewport the view still holds the posts.
  const handleGrow = useCallback(() => {
    if ((section.current?.getBoundingClientRect().top ?? 0) >= 0) onGrow();
  }, [onGrow]);
  const handleExpandedChange = useCallback(
    (next: boolean) => {
      flushSync(() => setExpanded(next));
      handleGrow();
    },
    [handleGrow],
  );
  return (
    <section ref={section} className={styles.root} aria-label="要約">
      <Disclosure isExpanded={isExpanded} onExpandedChange={handleExpandedChange}>
        <h2>
          <Button slot="trigger" className={styles.trigger}>
            <span className={styles.arrow} />
            <Facts digest={digest} newer={newer} now={now} />
          </Button>
        </h2>
        <DisclosurePanel>{isExpanded ? <DigestPanel digest={digest} newer={newer} onGrow={handleGrow} /> : null}</DisclosurePanel>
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

/** The thread's digest, folded (#117). Only the route loader reads it, so the row never comes in late and never fails the page. */
export const ThreadDigest = ({ threadID, end, onGrow }: ThreadDigestProps) => {
  const client = useApiClient();
  const { data: digest, dataUpdatedAt } = useQuery({ ...threadDigestQueryOptions(client, threadID), enabled: false });
  if (digest == null) return null;
  return <DigestRow digest={digest} now={dataUpdatedAt} end={end} onGrow={onGrow} />;
};
