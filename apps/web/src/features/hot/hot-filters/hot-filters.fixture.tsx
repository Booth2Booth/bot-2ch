import type { HotSort } from '@bot-2ch/domain/hot';
import type { BoardSlug } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { useMemo, useState } from 'react';
import { board } from '../../../server/domain.fixture';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { boardActivityQueryOptions } from '../../api/social';
import type { HotSearch } from '../hot-search';
import { HotFilterRow } from './index';
import * as styles from './styles.css';

export const LONG = 'a-very-long-board-slug-of-32-chr' as BoardSlug;
export const DEV = 'dev' as BoardSlug;
const BOARDS = [
  { ...board, slug: DEV, title: '開発メモ' },
  { ...board, slug: LONG, title: '名前のとても長い板' },
];

const api = createApiClient(async () => new Promise<never>(() => undefined));

const Row = ({ initial }: { readonly initial: HotSearch }) => {
  const [search, setSearch] = useState(initial);
  const change = useMemo(
    () => ({
      sort: (sort: HotSort) => setSearch((prev) => ({ ...prev, sort })),
      board: (next: BoardSlug | undefined) => setSearch((prev) => ({ ...prev, board: next })),
    }),
    [],
  );
  return (
    <main>
      <section className={styles.root} data-testid="filters">
        <HotFilterRow search={search} onSort={change.sort} onBoard={change.board} />
      </section>
    </main>
  );
};

/** The filters of /hot, which keep what is chosen; without the boards they are still being read. */
export const Filters = ({ search, hasBoards = true }: { readonly search: HotSearch; readonly hasBoards?: boolean }) => {
  const [parts] = useState(() => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY, retry: false } } });
    if (hasBoards)
      queryClient.setQueryData(
        boardActivityQueryOptions(api).queryKey,
        BOARDS.map((one) => ({ board: { ...one, lastPostedAt: 0 }, threadCount: 1 })),
      );
    const root = createRootRoute();
    const hot = createRoute({ getParentRoute: () => root, path: '/hot', component: () => <Row initial={search} /> });
    return { queryClient, router: createRouter({ routeTree: root.addChildren([hot]), history: createMemoryHistory({ initialEntries: ['/hot'] }) }) };
  });
  return (
    <QueryClientProvider client={parts.queryClient}>
      <ApiClientProvider client={api}>
        <RouterProvider router={parts.router as never} />
      </ApiClientProvider>
    </QueryClientProvider>
  );
};
