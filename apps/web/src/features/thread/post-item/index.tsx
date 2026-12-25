import type { ShownPost, PostNo, ThreadID } from '@bot-2ch/domain/model';
import { Fragment, memo, useCallback } from 'react';
import { useApiClient } from '../../api/api-context';
import { readChunk } from '../../api/client';
import { AttachmentList } from '../../attachments/attachment-list';
import { formatPostedAt, isoOf } from '../../format';
import { PostBody } from '../../markdown/post-body';
import type { ReplyAnchorComponent } from '../../markdown/post-markdown';
import { postElementID } from '../../markdown/reply-anchor';
import { PostMenu } from '../post-menu';
import { QuestionNote } from '../question-note';
import * as styles from './styles.css';

export type PostItemProps = {
  readonly threadID: ThreadID;
  readonly post: ShownPost;
  readonly anchor: ReplyAnchorComponent;
  /** `list` is a post in the thread (with its id to jump to); `preview` is the same post inside a popover. */
  readonly variant: 'list' | 'preview';
  /** Code characters the body may highlight: the post's share of its page budget, or MAX_PREVIEW_CHARS in a preview. */
  readonly highlightChars: number;
};

const VisibleBody = ({
  threadID,
  post,
  state,
  anchor,
  highlightChars,
}: {
  readonly threadID: ThreadID;
  readonly post: ShownPost;
  readonly state: Extract<ShownPost['state'], { kind: 'visible' }>;
  readonly anchor: ReplyAnchorComponent;
  readonly highlightChars: number;
}) => {
  const client = useApiClient();
  const fetchChunk = useCallback(async (offset: number, length: number) => readChunk(client, threadID, post.no, offset, length), [client, threadID, post.no]);
  return (
    <>
      <PostBody body={state.body} attachments={state.attachments} anchor={anchor} fetchChunk={fetchChunk} highlightChars={highlightChars} />
      <AttachmentList attachments={state.attachments} />
    </>
  );
};

const Author = ({ state }: { readonly state: ShownPost['state'] }) => {
  switch (state.kind) {
    case 'visible':
      return (
        <span className={styles.author}>
          <span className={styles.name}>{state.author.name}</span>
          {state.author.trip === null ? null : <span className={styles.trip}>◆{state.author.trip}</span>}
        </span>
      );
    case 'deleted':
      return (
        <span className={styles.author} lang="en">
          Deleted
        </span>
      );
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

/** Where a reader of an outdated post should go; the post itself stays as it was written. */
const CorrectionNote = ({ state, anchor: Anchor }: { readonly state: ShownPost['state']; readonly anchor: ReplyAnchorComponent }) =>
  state.kind === 'visible' && state.correctedBy.length > 0 ? (
    <p className={styles.correction} lang="en">
      Corrected by
      {state.correctedBy.map((no) => (
        <Fragment key={no}>
          {' '}
          <Anchor no={no}>&gt;&gt;{no}</Anchor>
        </Fragment>
      ))}
    </p>
  ) : null;

const Body = ({ threadID, post, anchor, highlightChars }: Pick<PostItemProps, 'threadID' | 'post' | 'anchor' | 'highlightChars'>) => {
  const { state } = post;
  switch (state.kind) {
    case 'visible':
      return <VisibleBody threadID={threadID} post={post} state={state} anchor={anchor} highlightChars={highlightChars} />;
    case 'deleted':
      return (
        <p className={styles.deleted} lang="en">
          This post was deleted.
        </p>
      );
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

const headerID = (variant: PostItemProps['variant'], no: PostNo): string => `${variant}-${postElementID(no)}-header`;

/** One post (design spec §9): number, name◆trip, time, body and attachments; a deleted post is a placeholder. */
export const PostItem = memo(({ threadID, post, anchor, variant, highlightChars }: PostItemProps) => (
  <article
    className={styles.root}
    id={variant === 'list' ? postElementID(post.no) : undefined}
    tabIndex={variant === 'list' ? -1 : undefined}
    aria-labelledby={headerID(variant, post.no)}
    data-state={post.state.kind}
    data-variant={variant}
  >
    {/* The menu sits beside the header, not in it: the header names the article. */}
    <div className={styles.headerRow}>
      <header className={styles.header} id={headerID(variant, post.no)}>
        <span className={styles.no}>{post.no}</span>
        <Author state={post.state} />
        <time className={styles.time} dateTime={isoOf(post.createdAt)}>
          {formatPostedAt(post.createdAt)}
        </time>
      </header>
      {variant === 'list' ? <PostMenu no={post.no} isDeleted={post.state.kind === 'deleted'} /> : null}
    </div>
    {post.state.kind === 'visible' ? <QuestionNote links={post.state} threadID={threadID} anchor={anchor} /> : null}
    <CorrectionNote state={post.state} anchor={anchor} />
    <Body threadID={threadID} post={post} anchor={anchor} highlightChars={highlightChars} />
  </article>
));
PostItem.displayName = 'PostItem';
