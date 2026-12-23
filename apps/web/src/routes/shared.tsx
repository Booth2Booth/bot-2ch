import { createFileRoute } from '@tanstack/react-router';
import { PageMain, PageTitle } from '../components/page-main';
import { QueryBoundary } from '../components/query-boundary';
import { loadShared } from '../features/api/page-blocks';
import { SharedList, SharedListSkeleton } from '../features/share/shared-list';

const NO_KEYS: readonly unknown[] = [];

const SharedPage = () => (
  <PageMain>
    <PageTitle>公開中のスレ</PageTitle>
    <QueryBoundary fallback={<SharedListSkeleton />} resetKeys={NO_KEYS}>
      <SharedList />
    </QueryBoundary>
  </PageMain>
);

export const Route = createFileRoute('/shared')({
  loader: async ({ context, preload }) => loadShared({ ...context, preload }),
  // The document carries the public URLs (SSR), as GET /api/shares does.
  headers: () => ({ 'Cache-Control': 'private, no-store' }),
  head: () => ({ meta: [{ title: '公開中のスレ | bot-2ch' }] }),
  component: SharedPage,
});
