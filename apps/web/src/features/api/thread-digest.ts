import type { ThreadID } from '@bot-2ch/domain/model';
import type { DigestStatus, ThreadDigest } from '@bot-2ch/domain/thread-digest';
import { isServer, queryOptions } from '@tanstack/react-query';
import { type ApiClient, failure } from './client';
import { retryUnlessNotFound } from './queries';

const getThreadDigest = async (client: ApiClient, threadID: ThreadID): Promise<DigestStatus | null> => {
  const response = await client.api.threads[':id'].digest.$get({ param: { id: threadID } });
  switch (response.status) {
    case 200:
      return (await response.json()).digest;
    default:
      throw await failure(response);
  }
};

const getThreadDigestText = async (client: ApiClient, threadID: ThreadID, version: number): Promise<ThreadDigest> => {
  const response = await client.api.threads[':id'].digest[':version'].$get({ param: { id: threadID, version: String(version) } });
  switch (response.status) {
    case 200:
      return (await response.json()).digest;
    default:
      throw await failure(response);
  }
};

/** What the digest covers, or null. Read by the route loader on every visit; a page without the answer draws no digest. */
export const threadDigestQueryOptions = (client: ApiClient, threadID: ThreadID) =>
  queryOptions({ queryKey: ['thread', threadID, 'digest'] as const, queryFn: async () => getThreadDigest(client, threadID), staleTime: 0, retry: false });

/** The text of one version, read when the reader opens it. Not again on focus: it would change under the reader. */
export const threadDigestTextQueryOptions = (client: ApiClient, threadID: ThreadID, version: number) =>
  queryOptions({
    queryKey: ['thread', threadID, 'digest', version] as const,
    queryFn: async () => getThreadDigestText(client, threadID, version),
    retry: retryUnlessNotFound(isServer),
    refetchOnWindowFocus: false,
  });
