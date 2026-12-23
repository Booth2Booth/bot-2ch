import type { LatestCursor } from '@bot-2ch/domain/latest-cursor';
import type { AttachmentID, FileAttachment, ThreadID } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { type ReactNode, Suspense } from 'react';
import { ApiClientProvider } from '../../features/api/api-context';
import { createApiClient } from '../../features/api/client';
import { boardQueryKey, searchQueryOptions, viewerQueryOptions } from '../../features/api/queries';
import { boardActivityQueryOptions, hotQueryOptions, tripPostsQueryOptions } from '../../features/api/social';
import { AttachmentList } from '../../features/attachments/attachment-list';
import { BoardHeader, ThreadList } from '../../features/board/board-view';
import { threadListKey } from '../../features/board/cache';
import { homeHot, HomeLayout } from '../../features/home/home-layout';
import { HotBoardFilter, HotQueryForm, HotWindowSwitch } from '../../features/hot/hot-filters';
import * as filterStyles from '../../features/hot/hot-filters/styles.css';
import { HotList } from '../../features/hot/hot-list';
import { HotSortSwitch } from '../../features/hot/hot-sort-switch';
import { SearchForm, SearchResults } from '../../features/search/search-view';
import { TripPosts } from '../../features/trip/trip-posts';
import { SLUG, THREAD_ID, board, no, thread } from '../../server/domain.fixture';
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

const seeded = (): QueryClient => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, retry: false } } });
  const threads = TITLES.map((title, index) => ({ id: `${THREAD_ID}${index}` as ThreadID, board: SLUG, title, postCount: 90 - index, lastPostedAt: AT, count: 6, ratePerDay: 60 - index }));
  const post = { board: SLUG, threadID: THREAD_ID, no: no(3), title: TITLES[0], excerpt: '本文の抜粋です。' };
  queryClient.setQueryData(viewerQueryOptions(api).queryKey, { admin: false });
  queryClient.setQueryData(boardQueryKey(SLUG), board);
  queryClient.setQueryData(boardActivityQueryOptions(api).queryKey, [{ board: { ...board, lastPostedAt: AT }, threadCount: 3 }]);
  queryClient.setQueryData(hotQueryOptions(api, HOT).queryKey, { window: '24h', sort: 'momentum', threads, nextCursor: null }, { updatedAt: AT });
  queryClient.setQueryData(threadListKey(SLUG, 'bump'), { pages: [{ items: TITLES.map((title, i) => ({ ...thread, id: `${THREAD_ID}${i}`, title })), nextCursor: 'c' }], pageParams: [undefined] });
  queryClient.setQueryData(searchQueryOptions(api, 'まとめ').queryKey, [{ ...post, score: 1 }]);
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
  bytes: 120_000,
  retainUntil: null,
  sha256: null,
  createdAt: AT,
  state: { kind: 'attached', attachedAt: AT },
};

const FILES = [FILE];

const Hot = () => (
  <>
    <PageTitle>Hot threads</PageTitle>
    <section className={filterStyles.root}>
      <HotQueryForm query="" onQuery={noop} />
      <div className={filterStyles.row}>
        <div className={filterStyles.switches}>
          <HotSortSwitch sort="momentum" onSort={noop} />
          <HotWindowSwitch search={SEARCH} />
        </div>
        <HotBoardFilter onBoard={noop} />
      </div>
    </section>
    <HotList params={HOT} label="Hot" />
  </>
);

const SCREENS = {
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
  trip: () => <TripPosts trip={TRIP} />,
  attachments: () => <AttachmentList attachments={FILES} />,
  error: () => <RouteError error={new Error('x')} reset={noop} />,
} as const satisfies Readonly<Record<string, () => ReactNode>>;

export type ScreenName = keyof typeof SCREENS;
export const SCREEN_NAMES = Object.keys(SCREENS) as readonly ScreenName[];

export const Screen = ({ name }: { readonly name: ScreenName }) => {
  const Body = SCREENS[name];
  const page = () => (
    <div className={siteStyles.root} data-testid="screen">
      <SiteHeader notify={null} />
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
    <QueryClientProvider client={seeded()}>
      <ApiClientProvider client={api}>
        <RouterProvider router={router} />
      </ApiClientProvider>
    </QueryClientProvider>
  );
};
