import { shareTokenSchema } from '@bot-2ch/domain/share-token';
import { createFileRoute } from '@tanstack/react-router';
import { RouteError } from '../../components/route-fallbacks';
import { getApiFetch } from '../../features/api/api-fetch';
import type { ApiFetch } from '../../features/api/client';
import { ROBOTS_NOINDEX } from '../../features/route/bare';
import { pageTitle, parseOrNotFound, rethrowNotFound } from '../../features/route/page';
import { ShareNotFound, SharePage } from '../../features/share/share-page';
import { type SharedThread, createShareClient, loadSharedThread } from '../../features/share/share-thread';

/** Picks the fetch at call time: the Start request context during SSR, the browser's after hydration. */
const pageFetch: ApiFetch = async (input, init) => getApiFetch()(input, init);

const loadShare = async (token: string): Promise<SharedThread> => {
  try {
    return await loadSharedThread(createShareClient(token, pageFetch));
  } catch (error) {
    return rethrowNotFound(error);
  }
};

// key: another token is another thread, with a cache of its own.
const ShareRoutePage = () => {
  const { token } = Route.useParams();
  const shared = Route.useLoaderData();
  return <SharePage key={token} token={token} shared={shared} fetch={pageFetch} />;
};

export const Route = createFileRoute('/s/$token')({
  params: {
    parse: (raw) => ({ token: parseOrNotFound(shareTokenSchema, raw.token) }),
    stringify: ({ token }) => ({ token }),
  },
  staticData: { bare: true },
  loader: async ({ params }) => loadShare(params.token),
  // The page's cache holds the reads after this one; a reload (Back to a #res-N) would only spend the share host's limit.
  staleTime: Number.POSITIVE_INFINITY,
  head: ({ loaderData }) => ({ meta: [{ title: pageTitle(loaderData?.title) }, ROBOTS_NOINDEX] }),
  notFoundComponent: ShareNotFound,
  errorComponent: RouteError,
  component: ShareRoutePage,
});
