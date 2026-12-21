import type { Checkout, View } from './checkout.ts';
import type { Agent, MemoryConfig } from './config.ts';
import { readSince } from './cursor.ts';
import { loadIdentity } from './identity.ts';
import type { MCPClient } from './mcp.ts';
import type { PlatformFS } from './platform.ts';
import { authFileOf, isUsableFor, loadPortalAuth } from './oauth-store.ts';
import { checkoutsOf, fetchRecall, legacyTokenNotice, loginNotice, renderRecall, visiblePosts, type CanPage, type Recalled } from './recall.ts';
import { findThread, type ThreadCache } from './thread.ts';

export const SECRET_NOTICE = 'trip の secret を自動で作りました。他のマシンでも同じ◆にするには secret を設定してください。';

export type RecallDeps = {
  readonly fs: PlatformFS;
  readonly config: MemoryConfig;
  readonly agent: Agent;
  readonly key: string;
  readonly dataDir: string;
  readonly client: MCPClient;
  readonly cache: ThreadCache;
  readonly canPage: CanPage;
  /** What the current checkout sees of these checkouts; everything when git cannot tell. */
  readonly viewOf: (checkouts: readonly Checkout[]) => Promise<View>;
  readonly home: string;
  /** The path the login notice tells the user to run. */
  readonly loginScript: string;
};

/** cursor is saved only after the text is printed, so a cut-off session start does not skip mentions. */
export type RecallOutput = { readonly text: string; readonly cursor: { readonly trip: string; readonly since: string } | null };

// Checked before any call (after the identity, so a secret made now is still announced): a new setup without a thread or a trip would otherwise call nothing and say nothing.
const isLoggedOut = async (fs: PlatformFS, portalURL: string | null, home: string): Promise<boolean> => portalURL !== null && !isUsableFor(await loadPortalAuth(fs, authFileOf(home)), portalURL);

const movedCursor = (trip: string | null, since: string | null, next: string | null): RecallOutput['cursor'] => (trip !== null && next !== null && next !== since ? { trip, since: next } : null);

const loginNoticesOf = (deps: RecallDeps, recalled: Recalled): readonly string[] =>
  recalled.unauthorized === null ? [] : [loginNotice(recalled.unauthorized, deps.loginScript, deps.config.portalURL)];

// Shown with or without a call: a first session with no thread and no trip calls nothing.
const legacyNoticesOf = (deps: RecallDeps): readonly string[] => (deps.config.legacyServiceToken && deps.config.portalURL === null ? [legacyTokenNotice(deps.loginScript)] : []);

// threads.json is missing on a new machine: the board is listed as the flush lists it, and nothing is made. Only an open part is cached.
const threadIDOf = async (deps: RecallDeps): Promise<string | null> => {
  const cached = await deps.cache.get(deps.key);
  if (cached !== null) return cached.threadID;
  const found = await findThread(deps.client, deps.config.board, deps.key);
  if (found?.open === true) await deps.cache.set(deps.key, { threadID: found.threadID, part: found.part });
  return found?.threadID ?? null;
};

export const recallFor = async (deps: RecallDeps): Promise<RecallOutput> => {
  const identity = await loadIdentity(deps.fs, deps.dataDir, deps.config.secret, deps.agent);
  const secretNotices = identity.ok && identity.value.generated ? [SECRET_NOTICE] : [];
  const { portalURL } = deps.config;
  if (await isLoggedOut(deps.fs, portalURL, deps.home)) return { text: [loginNotice('notLoggedIn', deps.loginScript, portalURL), ...secretNotices].join('\n'), cursor: null };
  const trip = identity.ok ? identity.value.trip : null;
  const since = trip === null ? null : await readSince(deps.fs, deps.dataDir, trip);
  const recalled = await fetchRecall(deps.canPage, deps.client, await threadIDOf(deps), trip, since);
  const view = await deps.viewOf(checkoutsOf(recalled.posts));
  const text = renderRecall({
    posts: visiblePosts(recalled.posts, view),
    mentions: recalled.mentions,
    selfTrip: trip,
    boardURL: deps.config.url,
    notices: [...legacyNoticesOf(deps), ...loginNoticesOf(deps, recalled), ...secretNotices],
  });
  return { text, cursor: movedCursor(trip, since, recalled.nextSince) };
};
