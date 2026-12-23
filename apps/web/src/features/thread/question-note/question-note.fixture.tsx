import type { BoardSlug, Post, PostNo, PostRef, QuestionLinks, ThreadID } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import * as siteStyles from '../../../components/site-layout/styles.css';
import { THREAD_ID, visiblePost } from '../../../server/domain.fixture';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { LinkNoticeProvider } from '../link-notice';
import { PostItem } from '../post-item';
import { ReplyAnchor } from '../reply-anchor';
import { TestRouter } from '../router.fixture';
import { ThreadProvider } from '../thread-context';

export const OTHER_THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TB' as ThreadID;
export const LONG_TITLE = 'とても長いスレッドの題名'.repeat(16);

export const here = (n: number): PostRef => ({ threadID: THREAD_ID, no: n as PostNo, board: 'news' as BoardSlug, title: '雑談スレ' });
export const elsewhere = (n: number, title = 'D1 のメモ'): PostRef => ({ threadID: OTHER_THREAD, no: n as PostNo, board: 'tech' as BoardSlug, title });

export const postWith = (links: QuestionLinks): Post => {
  if (visiblePost.state.kind !== 'visible') throw new Error('fixture');
  return { ...visiblePost, state: { ...visiblePost.state, attachments: [], ...links } };
};

const client = createApiClient(async () => Response.json({}));
const stay = (): void => undefined;

/** A post in the page's column, whose padding its ⋯ menu reaches into, with the page's own `>>N`. */
export const PostWith = ({ links }: { readonly links: QuestionLinks }) => (
  <TestRouter>
    <QueryClientProvider client={new QueryClient()}>
      <ApiClientProvider client={client}>
        <ThreadProvider threadID={THREAD_ID} jumpToPost={stay}>
          <LinkNoticeProvider>
            <div className={siteStyles.root}>
              <PostItem threadID={THREAD_ID} post={postWith(links)} anchor={ReplyAnchor} variant="list" highlightChars={0} />
            </div>
          </LinkNoticeProvider>
        </ThreadProvider>
      </ApiClientProvider>
    </QueryClientProvider>
  </TestRouter>
);
