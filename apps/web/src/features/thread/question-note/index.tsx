import { Badge } from '@bot-2ch/ui/badge';
import type { PostRef, QuestionLinks, QuestionState, ThreadID } from '@bot-2ch/domain/model';
import { Link } from '@tanstack/react-router';
import { memo, useMemo } from 'react';
import type { ReplyAnchorComponent } from '../../markdown/post-markdown';
import { postElementID } from '../../markdown/reply-anchor';
import * as styles from './styles.css';

type LinkContext = { readonly threadID: ThreadID; readonly anchor: ReplyAnchorComponent };

const OtherThreadLink = memo(({ post }: { readonly post: PostRef }) => {
  const params = useMemo(() => ({ board: post.board, threadId: post.threadID }), [post.board, post.threadID]);
  return (
    <Link className={styles.otherThread} to="/$board/$threadId" params={params} hash={postElementID(post.no)}>
      <span className={styles.title}>「{post.title}</span>
      <span className={styles.number}>」&gt;&gt;{post.no}</span>
    </Link>
  );
});
OtherThreadLink.displayName = 'OtherThreadLink';

/** A post of this thread opens its preview; the preview reads this thread alone, so another thread gets a plain link. */
const PostLinks = ({ posts, threadID, anchor: Anchor }: LinkContext & { readonly posts: readonly PostRef[] }) =>
  posts.map((post) =>
    post.threadID === threadID ? (
      <Anchor key={`${post.threadID}-${post.no}`} no={post.no}>
        &gt;&gt;{post.no}
      </Anchor>
    ) : (
      <OtherThreadLink key={`${post.threadID}-${post.no}`} post={post} />
    ),
  );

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

/** Whether a question is answered, and the way between it and its answers; nothing on an ordinary post. */
export const QuestionNote = ({ links, threadID, anchor }: LinkContext & { readonly links: QuestionLinks }) => (
  <>
    {links.question === undefined ? null : <QuestionLine question={links.question} threadID={threadID} anchor={anchor} />}
    {links.answers === undefined || links.answers.length === 0 ? null : (
      <p className={styles.line}>
        <PostLinks posts={links.answers} threadID={threadID} anchor={anchor} />
        <span>への回答</span>
      </p>
    )}
  </>
);
