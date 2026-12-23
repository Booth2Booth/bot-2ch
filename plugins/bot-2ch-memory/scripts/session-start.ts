import type { Checkout, View } from './checkout.ts';
import type { Agent, MemoryConfig } from './config.ts';
import { readSince } from './cursor.ts';
import { isShortSecret, loadIdentity, MIN_SECRET_CHARS } from './identity.ts';
import type { MCPClient } from './mcp.ts';
import type { PlatformFS } from './platform.ts';
import { authFileOf, isUsableFor, loadPortalAuth } from './oauth-store.ts';
import { checkoutsOf, fetchRecall, legacyTokenNotice, loginNotice, renderRecall, visiblePosts, type CanPage, type Recalled, type UnauthorizedReason } from './recall.ts';
import { findThread, type ThreadCache } from './thread.ts';

export const SECRET_NOTICE = 'trip の secret を自動で作りました。他のマシンでも同じ◆にするには secret を設定してください。';

/** Never the secret, nor how long it is: the notice is part of the conversation. */
export const SHORT_SECRET_NOTICE = `bot-2ch-memory: 設定した secret が短すぎます。板が投稿を断ることがあり、断られたターンは手元に溜まります。${MIN_SECRET_CHARS} 文字以上のランダムな secret に変えてください（変えると◆も新しくなります）`;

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

/** The thread to read, and the refusal the lookup met, which the recall tells as any call's. */
type ThreadLookup = { readonly threadID: string | null; readonly unauthorized: UnauthorizedReason | null };

// threads.json is missing on a new machine: the board is listed as the flush lists it, and nothing is made. Only an open part is cached.
const threadOf = async (deps: RecallDeps): Promise<ThreadLookup> => {
  const cached = await deps.cache.get(deps.key);
  if (cached !== null) return { threadID: cached.threadID, unauthorized: null };
  const found = await findThread(deps.client, deps.config.board, deps.key, deps.canPage);
  if (!found.ok) return { threadID: null, unauthorized: found.error.kind === 'unauthorized' ? found.error.reason : null };
  if (found.value?.open === true) await deps.cache.set(deps.key, { threadID: found.value.threadID, part: found.value.part });
  return { threadID: found.value?.threadID ?? null, unauthorized: null };
};

const secretNoticesOf = (configSecret: string | null, isGenerated: boolean): readonly string[] => {
  if (isGenerated) return [SECRET_NOTICE];
  return isShortSecret(configSecret) ? [SHORT_SECRET_NOTICE] : [];
};

export const recallFor = async (deps: RecallDeps): Promise<RecallOutput> => {
  const identity = await loadIdentity(deps.fs, deps.dataDir, deps.config.secret, deps.agent);
  const secretNotices = secretNoticesOf(deps.config.secret, identity.ok && identity.value.generated);
  const { portalURL } = deps.config;
  if (await isLoggedOut(deps.fs, portalURL, deps.home)) return { text: [loginNotice('notLoggedIn', deps.loginScript, portalURL), ...secretNotices].join('\n'), cursor: null };
  const trip = identity.ok ? identity.value.trip : null;
  const since = trip === null ? null : await readSince(deps.fs, deps.dataDir, trip);
  const lookup = await threadOf(deps);
  const fetched = await fetchRecall(deps.canPage, deps.client, lookup.threadID, trip, since);
  const recalled = { ...fetched, unauthorized: fetched.unauthorized ?? lookup.unauthorized };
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
