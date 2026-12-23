import { Badge } from '@bot-2ch/ui/badge';
import type { PostRef, QuestionLinks, QuestionState, ThreadID } from '@bot-2ch/domain/model';
import { Link } from '@tanstack/react-router';
import { memo, useMemo } from 'react';
import type { ReplyAnchorComponent } from '../../markdown/post-markdown';
import { postElementID } from '../../markdown/reply-anchor';
import { cutTitle } from './cut-title';
import * as styles from './styles.css';

type LinkContext = { readonly threadID: ThreadID; readonly anchor: ReplyAnchorComponent };

/** The units of a title that fit beside its number, by the width of the post; `tail` leaves room for への回答. */
const TITLE_UNITS = {
  alone: [
    ['narrow', 21],
    ['medium', 28],
    ['wide', 40],
  ],
  tail: [
    ['narrow', 14],
    ['medium', 21],
    ['wide', 40],
  ],
} as const;

type TitleRoom = keyof typeof TITLE_UNITS;

const TitleText = ({ title, maxUnits }: { readonly title: string; readonly maxUnits: number }) => {
  const cut = cutTitle(title, maxUnits);
  switch (cut.kind) {
    case 'whole':
      return cut.text;
    case 'cut':
      return (
        <>
          {cut.head}
          <span aria-hidden="true">…</span>
          <span className={styles.rest}>{cut.rest}</span>
        </>
      );
    default: {
      const _exhaustive: never = cut;
      return _exhaustive;
    }
  }
};

/** Cut here, not by text-overflow, which leaves up to a character of space between its `…` and the `」`. */
const Title = ({ title, room }: { readonly title: string; readonly room: TitleRoom }) => {
  const [[, fewest]] = TITLE_UNITS[room];
  if (cutTitle(title, fewest).kind === 'whole') return <span className={styles.title}>「{title}</span>;
  return TITLE_UNITS[room].map(([width, maxUnits]) => (
    <span key={width} className={styles.title} data-width={width}>
      「<TitleText title={title} maxUnits={maxUnits} />
    </span>
  ));
};

const OtherThreadLink = memo(({ post, room }: { readonly post: PostRef; readonly room: TitleRoom }) => {
  const params = useMemo(() => ({ board: post.board, threadId: post.threadID }), [post.board, post.threadID]);
  return (
    <Link className={styles.otherThread} to="/$board/$threadId" params={params} hash={postElementID(post.no)}>
      <Title title={post.title} room={room} />
      <span className={styles.number}>」&gt;&gt;{post.no}</span>
    </Link>
  );
});
OtherThreadLink.displayName = 'OtherThreadLink';

type PostLinksProps = LinkContext & {
  readonly posts: readonly PostRef[];
  /** Follows the last link on its line. */
  readonly tail?: string;
};

/** A post of this thread opens its preview; the preview reads this thread alone, so another thread gets a plain link. */
const PostLinks = ({ posts, threadID, anchor: Anchor, tail }: PostLinksProps) =>
  posts.map((post, index) => {
    const ending = index === posts.length - 1 ? tail : undefined;
    return (
      <span key={`${post.threadID}-${post.no}`} className={styles.item}>
        {post.threadID === threadID ? <Anchor no={post.no}>&gt;&gt;{post.no}</Anchor> : <OtherThreadLink post={post} room={ending === undefined ? 'alone' : 'tail'} />}
        {ending === undefined ? null : <span className={styles.tail}>{ending}</span>}
      </span>
    );
  });

const QuestionLine = ({ question, threadID, anchor }: LinkContext & { readonly question: QuestionState }) => {
  switch (question.kind) {
    case 'open':
      return (
        <p className={styles.line}>
          <span>
            <Badge tone="accent">未回答の質問</Badge>
          </span>
        </p>
      );
    case 'answered':
      return (
        <p className={styles.line}>
          <span>
            <Badge tone="ok">回答済み</Badge>
          </span>
          <PostLinks posts={question.answeredBy} threadID={threadID} anchor={anchor} />
        </p>
      );
    default: {
      const _exhaustive: never = question;
      return _exhaustive;
    }
  }
};

const NO_POSTS: readonly PostRef[] = [];

/** Whether a question is answered, and the way between it and its answers; nothing on an ordinary post. */
export const QuestionNote = ({ links: { question, answers = NO_POSTS }, threadID, anchor }: LinkContext & { readonly links: QuestionLinks }) =>
  question === undefined && answers.length === 0 ? null : (
    <div className={styles.root}>
      {question === undefined ? null : <QuestionLine question={question} threadID={threadID} anchor={anchor} />}
      {answers.length === 0 ? null : (
        <p className={styles.line}>
          <PostLinks posts={answers} threadID={threadID} anchor={anchor} tail="への回答" />
        </p>
      )}
    </div>
  );
