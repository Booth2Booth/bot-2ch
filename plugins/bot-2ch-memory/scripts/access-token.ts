import { expiresAtMSOf, refreshTokens, type TokenSet } from './oauth-flow.ts';
import { isUsableFor, loadPortalAuth, needsRefresh, savePortalAuth, type PortalAuth } from './oauth-store.ts';
import type { HttpFetch, PlatformFS } from './platform.ts';
import { err, ok, type Result } from './result.ts';
import { timeoutSignal } from './values.ts';

/** notLoggedIn: no login, or the server refused the refresh (400 / 401). network: the refresh did not finish (other statuses, timeout, I/O). */
export type TokenError = 'notLoggedIn' | 'network';

/** refreshed: this token came from a refresh (or another process's, read back at refresh time). */
export type CurrentToken = { readonly token: string; readonly refreshed: boolean };

export type TokenSource = {
  /** The stored token, refreshed first when it is close to its expiry. A signal replaces the timeoutMS deadline. */
  readonly current: (signal?: AbortSignal) => Promise<Result<CurrentToken, TokenError>>;
  /** Call with the token the Portal answered 401 to. */
  readonly renew: (rejected: string, signal?: AbortSignal) => Promise<Result<string, TokenError>>;
  /** The client the stored login registered, or null without a usable login. */
  readonly clientID: () => Promise<string | null>;
};

type TokenSourceDeps = { readonly fs: PlatformFS; readonly file: string; readonly portalURL: string; readonly fetchFn: HttpFetch; readonly now: () => number; readonly timeoutMS: number };

const notLoggedIn = err('notLoggedIn' as const);

const withTokens = (auth: PortalAuth, tokens: TokenSet, nowMS: number): PortalAuth => ({
  ...auth,
  accessToken: tokens.accessToken,
  refreshToken: tokens.refreshToken ?? auth.refreshToken,
  expiresAtMS: expiresAtMSOf(tokens, nowMS),
});

const loadUsable = async (deps: TokenSourceDeps): Promise<PortalAuth | null> => {
  const auth = await loadPortalAuth(deps.fs, deps.file);
  return isUsableFor(auth, deps.portalURL) ? auth : null;
};

// A logout or another login that wrote while the refresh ran wins: writing ours would bring back a revoked or older grant.
const keepUnlessChanged = async (deps: TokenSourceDeps, sentFrom: PortalAuth, next: PortalAuth): Promise<Result<string, TokenError>> => {
  const latest = await loadPortalAuth(deps.fs, deps.file);
  if (latest?.accessToken !== sentFrom.accessToken) return isUsableFor(latest, deps.portalURL) ? ok(latest.accessToken) : notLoggedIn;
  await savePortalAuth(deps.fs, deps.file, next);
  return ok(next.accessToken);
};

const refreshFrom = async (deps: TokenSourceDeps, auth: PortalAuth, signal: AbortSignal | undefined): Promise<Result<string, TokenError>> => {
  if (auth.refreshToken === null) return notLoggedIn;
  const params = { clientID: auth.clientID, refreshToken: auth.refreshToken, resource: auth.resource };
  const refreshed = await refreshTokens(auth.tokenEndpoint, params, deps.fetchFn, signal ?? timeoutSignal(deps.timeoutMS));
  if (!refreshed.ok) return refreshed.error.kind === 'rejected' ? notLoggedIn : err('network');
  return keepUnlessChanged(deps, auth, withTokens(auth, refreshed.value, deps.now()));
};

/** Reads the file right before each refresh, so a token another process already saved is used instead. */
export const createTokenSource = (deps: TokenSourceDeps): TokenSource => ({
  current: async (signal) => {
    const auth = await loadUsable(deps);
    if (auth === null) return notLoggedIn;
    if (!needsRefresh(auth, deps.now())) return ok({ token: auth.accessToken, refreshed: false });
    const refreshed = await refreshFrom(deps, auth, signal);
    return refreshed.ok ? ok({ token: refreshed.value, refreshed: true }) : refreshed;
  },
  renew: async (rejected, signal) => {
    const auth = await loadUsable(deps);
    if (auth === null) return notLoggedIn;
    return auth.accessToken === rejected ? refreshFrom(deps, auth, signal) : ok(auth.accessToken);
  },
  clientID: async () => (await loadUsable(deps))?.clientID ?? null,
});
