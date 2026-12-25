import { canonicalPrincipal } from '@bot-2ch/domain/canonical-principal';
import { UnauthorizedError } from '@bot-2ch/domain/errors';
import type { Principal } from '@bot-2ch/domain/model';
import type { JWTPayload } from 'jose';
import { err, ok, type Result } from 'neverthrow';
import type { SessionEnd } from '../services/realtime/session-end';

// Per-request Cloudflare Access decision (design spec §3.2, §8.4). Stateless: no automaton, a pure decision.

/** The fixed principal of local development (ENVIRONMENT=development only). */
export const DEV_PRINCIPAL = 'dev@localhost' as Principal;

export type AccessConfig = {
  readonly environment: string;
  readonly teamDomain: string;
  readonly aud: string;
};

export type AccessDecision =
  | { readonly kind: 'bypass'; readonly principal: Principal }
  | { readonly kind: 'verify'; readonly token: string; readonly issuer: string; readonly audience: string; readonly certsURL: string }
  | { readonly kind: 'deny'; readonly reason: 'misconfigured' | 'missing-token' };

/** `https://<team>.cloudflareaccess.com` (scheme optional, trailing slashes dropped); anything not https is rejected. */
export const normalizeTeamDomain = (raw: string): string | undefined => {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (trimmed === '' || trimmed.startsWith('http://')) return undefined;
  return trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`;
};

export const decideAccess = (config: AccessConfig, token: string | undefined): AccessDecision => {
  if (config.environment === 'development') return { kind: 'bypass', principal: DEV_PRINCIPAL };
  const issuer = normalizeTeamDomain(config.teamDomain);
  const audience = config.aud.trim();
  if (issuer === undefined || audience === '') return { kind: 'deny', reason: 'misconfigured' };
  if (token === undefined || token === '') return { kind: 'deny', reason: 'missing-token' };
  return { kind: 'verify', token, issuer, audience, certsURL: `${issuer}/cdn-cgi/access/certs` };
};

const identityOf = (value: unknown): string | undefined => {
  const identity = typeof value === 'string' ? canonicalPrincipal(value) : '';
  return identity === '' ? undefined : identity;
};

/** User tokens carry `email`; service tokens carry the client ID in `common_name` and an empty `sub`. */
export const principalFromClaims = (claims: JWTPayload): Result<Principal, UnauthorizedError> => {
  const identity = identityOf(claims.email) ?? identityOf(claims.common_name);
  return identity === undefined ? err(new UnauthorizedError()) : ok(identity as Principal);
};

/** Only user tokens carry an `email`. */
export const hasEmailClaim = (claims: JWTPayload): boolean => identityOf(claims.email) !== undefined;

/** `exp` is in seconds. A token without one counts as already over: it opens no long-lived connection. */
export const sessionEndFromClaims = (claims: JWTPayload): SessionEnd => ({ kind: 'at', ms: Math.floor((claims.exp ?? 0) * 1000) });
