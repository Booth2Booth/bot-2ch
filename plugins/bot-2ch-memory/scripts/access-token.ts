import { expiresAtMSOf, refreshTokens, type TokenSet } from './oauth-flow.ts';
import { isUsableFor, loadPortalAuth, needsRefresh, savePortalAuth, type PortalAuth } from './oauth-store.ts';
import { err, ok, type Result } from './result.ts';

export type TokenSource = {
  /** The stored token, refreshed first when it is close to its expiry. A signal replaces the timeoutMS deadline. */
  readonly current: (signal?: AbortSignal) => Promise<Result<string, 'notLoggedIn'>>;
  /** Call with the token the Portal answered 401 to. */
  readonly renew: (rejected: string, signal?: AbortSignal) => Promise<Result<string, 'notLoggedIn'>>;
};

type TokenSourceDeps = { readonly file: string; readonly portalURL: string; readonly fetchFn: typeof fetch; readonly now: () => number; readonly timeoutMS: number };

const notLoggedIn = err('notLoggedIn' as const);

const withTokens = (auth: PortalAuth, tokens: TokenSet, nowMS: number): PortalAuth => ({
  ...auth,
  accessToken: tokens.accessToken,
  refreshToken: tokens.refreshToken ?? auth.refreshToken,
  expiresAtMS: expiresAtMSOf(tokens, nowMS),
});

const loadUsable = async (deps: TokenSourceDeps): Promise<PortalAuth | null> => {
  const auth = await loadPortalAuth(deps.file);
  return isUsableFor(auth, deps.portalURL) ? auth : null;
};

// A logout or another login that wrote while the refresh ran wins: writing ours would bring back a revoked or older grant.
const keepUnlessChanged = async (deps: TokenSourceDeps, sentFrom: PortalAuth, next: PortalAuth): Promise<Result<string, 'notLoggedIn'>> => {
  const latest = await loadPortalAuth(deps.file);
  if (latest?.accessToken !== sentFrom.accessToken) return isUsableFor(latest, deps.portalURL) ? ok(latest.accessToken) : notLoggedIn;
  await savePortalAuth(deps.file, next);
  return ok(next.accessToken);
};

const refreshFrom = async (deps: TokenSourceDeps, auth: PortalAuth, signal: AbortSignal | undefined): Promise<Result<string, 'notLoggedIn'>> => {
  if (auth.refreshToken === null) return notLoggedIn;
  const params = { clientID: auth.clientID, refreshToken: auth.refreshToken, resource: auth.resource };
  const refreshed = await refreshTokens(auth.tokenEndpoint, params, deps.fetchFn, signal ?? AbortSignal.timeout(deps.timeoutMS));
  if (!refreshed.ok) return refreshed.error.kind === 'rejected' ? notLoggedIn : ok(auth.accessToken);
  return keepUnlessChanged(deps, auth, withTokens(auth, refreshed.value, deps.now()));
};

/** Reads the file right before each refresh, so a token another process already saved is used instead. */
export const createTokenSource = (deps: TokenSourceDeps): TokenSource => ({
  current: async (signal) => {
    const auth = await loadUsable(deps);
    if (auth === null) return notLoggedIn;
    return needsRefresh(auth, deps.now()) ? refreshFrom(deps, auth, signal) : ok(auth.accessToken);
  },
  renew: async (rejected, signal) => {
    const auth = await loadUsable(deps);
    if (auth === null) return notLoggedIn;
    return auth.accessToken === rejected ? refreshFrom(deps, auth, signal) : ok(auth.accessToken);
  },
});
