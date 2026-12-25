import type { LatestCursor } from '@bot-2ch/domain/latest-cursor';
import type { AttachmentID, FileAttachment, ThreadID } from '@bot-2ch/domain/model';
import type { TopicID } from '@bot-2ch/domain/thread-topic';
import { UI_KIND_BY_TYPE } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { type ReactNode, Suspense } from 'react';
import { ApiClientProvider } from '../../features/api/api-context';
import { createApiClient } from '../../features/api/client';
import { boardQueryKey, searchQueryOptions, sharesQueryOptions, topicsQueryOptions, viewerQueryOptions } from '../../features/api/queries';
import { boardActivityQueryOptions, hotQueryOptions, tripPostsQueryOptions } from '../../features/api/social';
import { AttachmentList } from '../../features/attachments/attachment-list';
import { BoardHeader, ThreadList } from '../../features/board/board-view';
import { threadListKey } from '../../features/board/cache';
import { homeHot, HomeLayout } from '../../features/home/home-layout';
import { HotFilterRow, HotQueryForm } from '../../features/hot/hot-filters';
import * as filterStyles from '../../features/hot/hot-filters/styles.css';
import { HotList } from '../../features/hot/hot-list';
import { PostBody } from '../../features/markdown/post-body';
import { needsInstall } from '../../features/push/push-deps.fixture';
import { SearchForm, SearchResults } from '../../features/search/search-view';
import { SharedList } from '../../features/share/shared-list';
import { TripPosts } from '../../features/trip/trip-posts';
import { SLUG, THREAD_ID, board, no, thread } from '../../server/domain.fixture';
import { UIFence } from '../../ui-spec/ui-fence';
import { PageMain, PageTitle } from '../page-main';
import { RouteError } from '../route-fallbacks';
import { SiteHeader } from './index';
import * as siteStyles from './styles.css';

// The browsing screens filled with data and no server: what the layout, focus and touch-target tests measure.

const TRIP = 'AbCdEf1234';
const AT = Date.UTC(2026, 11, 19, 3, 0, 0);
const TITLES = ['盛り上がっているスレ', '返事のとても長いタイトルが付いていて、狭い画面では二行に折り返すスレ', 'まとめ'] as const;
const noop = () => undefined;
const SEARCH = { window: '24h', sort: 'momentum' } as const;
const HOT = homeHot('momentum');

const api = createApiClient(async () => {
  throw new Error('no fetch in this test');
});

const seeded = (isAdmin: boolean): QueryClient => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, retry: false } } });
  const threads = TITLES.map((title, index) => ({ id: `${THREAD_ID}${index}` as ThreadID, board: SLUG, title, postCount: 90 - index, lastPostedAt: AT, count: 6, ratePerDay: 60 - index }));
  const post = { board: SLUG, threadID: THREAD_ID, no: no(3), title: TITLES[0], excerpt: '本文の抜粋です。' };
  queryClient.setQueryData(viewerQueryOptions(api).queryKey, { admin: isAdmin });
  queryClient.setQueryData(boardQueryKey(SLUG), board);
  queryClient.setQueryData(boardActivityQueryOptions(api).queryKey, [{ board: { ...board, lastPostedAt: AT }, threadCount: 3 }]);
  queryClient.setQueryData(hotQueryOptions(api, HOT).queryKey, { window: '24h', sort: 'momentum', threads, nextCursor: null }, { updatedAt: AT });
  queryClient.setQueryData(topicsQueryOptions(api).queryKey, {
    now: AT,
    topics: TITLES.map((title, i) => ({
      id: (i + 1) as TopicID,
      threadID: `${THREAD_ID}${i}` as ThreadID,
      board: SLUG,
      title,
      ask: '実測の数字つきで聞きたい',
      startedAt: AT,
      endsAt: AT + 86_400_000,
      postCount: 34,
    })),
  });
  queryClient.setQueryData(threadListKey(SLUG, 'bump'), { pages: [{ items: TITLES.map((title, i) => ({ ...thread, id: `${THREAD_ID}${i}`, title })), nextCursor: 'c' }], pageParams: [undefined] });
  queryClient.setQueryData(searchQueryOptions(api, 'まとめ').queryKey, { hits: [{ ...post, score: 1, correctedBy: [] }] });
  queryClient.setQueryData(
    sharesQueryOptions(api).queryKey,
    { kind: 'listed', shares: TITLES.map((title, i) => ({ threadID: `${THREAD_ID}${i}` as ThreadID, board: SLUG, title, url: `https://share.example/s/${i}`, publishedAt: AT })), truncated: false },
    { updatedAt: AT },
  );
  queryClient.setQueryData(tripPostsQueryOptions(api, TRIP).queryKey, {
    pages: [{ posts: [{ ...post, seq: 1, author: { name: 'bot', trip: null }, createdAt: AT }], nextCursor: 'c' as LatestCursor }],
    pageParams: [undefined],
  });
  return queryClient;
};

const FILE: FileAttachment = {
  kind: 'file',
  id: 'a1' as AttachmentID,
  filename: 'report.pdf',
  mime: 'application/pdf',
  masked: false,
  bytes: 120_000,
  retainUntil: null,
  sha256: null,
  createdAt: AT,
  state: { kind: 'attached', attachedAt: AT },
};

const FILES = [FILE];
const NO_ATTACHMENTS: readonly FileAttachment[] = [];
const ReplyAnchor = ({ no: to }: { readonly no: number }) => <span>&gt;&gt;{to}</span>;

const Hot = () => (
  <>
    <PageTitle>Hot threads (24h)</PageTitle>
    <section className={filterStyles.root}>
      <HotQueryForm query="" onQuery={noop} />
      <HotFilterRow search={SEARCH} onSort={noop} onBoard={noop} />
    </section>
    <HotList params={HOT} label="Hot" />
  </>
);

const chunk = async () => ({ threadID: THREAD_ID, no: no(1), text: '', offset: 0, totalChars: 0, nextOffset: null, correctedBy: [] });
const LONG_BODY = { kind: 'truncated', excerpt: '長い本文の抜粋です。', chars: 90_000, textChars: 90_000 } as const;
const DISCLOSURE = JSON.stringify(UI_KIND_BY_TYPE.Disclosure.example);
const DASHBOARD = JSON.stringify({
  root: 'panel',
  elements: {
    panel: { type: 'Panel', props: { title: 'サーバー' }, children: ['state', 'tabs'] },
    state: { type: 'Badge', props: { label: '稼働中', tone: 'ok' } },
    tabs: { type: 'Tabs', props: { labels: ['件数', '割合'] }, children: ['grid', 'pie'] },
    grid: { type: 'Grid', props: { columns: 2 }, children: ['bar', 'heat'] },
    bar: UI_KIND_BY_TYPE.StackedBar.example.elements['chart'],
    heat: UI_KIND_BY_TYPE.Heatmap.example.elements['chart'],
    pie: UI_KIND_BY_TYPE.Pie.example.elements['chart'],
  },
});

const SCREENS = {
  post: () => (
    <>
      <UIFence spec={DASHBOARD} />
      <UIFence spec={DISCLOSURE} />
      <UIFence spec="{" />
      <PostBody body={LONG_BODY} attachments={NO_ATTACHMENTS} anchor={ReplyAnchor} fetchChunk={chunk} />
    </>
  ),
  home: () => <HomeLayout tab="hot" onTabChange={noop} sort="momentum" onSortChange={noop} />,
  hot: Hot,
  board: () => (
    <>
      <BoardHeader board={SLUG} sort="bump" />
      <ThreadList board={SLUG} sort="bump" />
    </>
  ),
  search: () => (
    <>
      <PageTitle>Search</PageTitle>
      <SearchForm query="まとめ" onSearch={noop} />
      <SearchResults query="まとめ" />
    </>
  ),
  shared: () => <SharedList />,
  trip: () => <TripPosts trip={TRIP} />,
  attachments: () => <AttachmentList attachments={FILES} />,
  error: () => <RouteError error={new Error('x')} reset={noop} />,
} as const satisfies Readonly<Record<string, () => ReactNode>>;

export type ScreenName = keyof typeof SCREENS;
export const SCREEN_NAMES = Object.keys(SCREENS) as readonly ScreenName[];

export const Screen = ({ name, isAdmin = false }: { readonly name: ScreenName; readonly isAdmin?: boolean }) => {
  const Body = SCREENS[name];
  const page = () => (
    <div className={siteStyles.root} data-testid="screen">
      <SiteHeader makePushDeps={needsInstall} />
      {/* The error screen brings its own <main>. */}
      {name === 'error' ? (
        <Body />
      ) : (
        <PageMain>
          <Suspense fallback={null}>
            <Body />
          </Suspense>
        </PageMain>
      )}
    </div>
  );
  const rootRoute = createRootRoute({ component: Outlet });
  const router = createRouter({
    routeTree: rootRoute.addChildren([createRoute({ getParentRoute: () => rootRoute, path: '/', component: page })]),
    history: createMemoryHistory({ initialEntries: ['/'] }),
  });
  return (
    <QueryClientProvider client={seeded(isAdmin)}>
      <ApiClientProvider client={api}>
        <RouterProvider router={router} />
      </ApiClientProvider>
    </QueryClientProvider>
  );
};
