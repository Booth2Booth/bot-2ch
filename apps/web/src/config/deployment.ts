// Deployment-specific values for cloudflare.config.ts. They come from the process environment (a shell
// export or a CI secret), never from tracked files; unset or empty values fall back to the generic names.
type DeploymentEnv = Readonly<Record<string, string | undefined>>;

type D1Target = { readonly name: string; readonly id: string };

/** Rate-limit namespace ids: numbers chosen per account, so they must not clash with another Worker's. */
type RateLimitNamespaces = { readonly write: string; readonly websocket: string; readonly search: string; readonly share: string; readonly read: string };

export type Deployment = {
  readonly d1: D1Target;
  readonly filesBucket: string;
  readonly bodiesBucket: string;
  /** Every Custom Domain of the Worker: BOT2CH_DOMAINS plus the share domain. */
  readonly domains: readonly string[];
  /** The public share host (SHARE_HOST): no Access application may cover it. Empty turns sharing off. */
  readonly shareDomain: string;
  readonly adminPrincipals: string;
  readonly rateLimitNamespaces: RateLimitNamespaces;
  /** The account of the R2 S3 endpoint presigned uploads go to; empty turns the presigned path off. */
  readonly r2AccountID: string;
  /** MAX_ATTACHMENT_BYTES as the Worker var's text: one file's cap (50 MiB unless the deployment raises it). */
  readonly maxAttachmentBytes: string;
  /** STORAGE_QUOTA_BYTES as text: what one principal may keep in R2 (50 GiB unless the deployment changes it). */
  readonly storageQuotaBytes: string;
  /** The Vectorize index of semantic search; empty turns it off. */
  readonly vectorizeIndex: string;
};

export type Environment = 'development' | 'production';

const D1_NAME = 'booth2booth-bot-2ch';

/** Placeholder id that keys the local D1 (dev, smoke). A deploy sets BOT2CH_D1_ID to the real database id. */
export const LOCAL_D1_ID = '00000000-0000-4000-8000-000000000000';

const valueOf = (env: DeploymentEnv, key: string): string | undefined => {
  const value = env[key];
  return value === '' ? undefined : value;
};

const toDomains = (raw: string): readonly string[] =>
  raw
    .split(',')
    .map((domain) => domain.trim())
    .filter((domain) => domain !== '');

const shareDomainOf = (env: DeploymentEnv): string => env['BOT2CH_SHARE_DOMAIN']?.trim() ?? '';

const withShareDomain = (domains: readonly string[], shareDomain: string): readonly string[] => (shareDomain === '' || domains.includes(shareDomain) ? domains : [...domains, shareDomain]);

/** BOT2CH_R2_ACCOUNT_ID, else the account the deploy itself targets. */
const r2AccountOf = (env: DeploymentEnv): string => valueOf(env, 'BOT2CH_R2_ACCOUNT_ID') ?? valueOf(env, 'CLOUDFLARE_ACCOUNT_ID') ?? '';

/** A byte limit the Worker would not parse; the message names the variables, never their values. */
export class MalformedDeploymentValueError extends Error {
  override readonly name = 'MalformedDeploymentValueError';
  // No parameter property: cloudflare.config.ts loads this file with Node's type stripping.
  readonly names: readonly string[];
  constructor(names: readonly string[]) {
    super(`${names.join(', ')} must be positive integers (bytes)`);
    this.names = names;
  }
}

const LIMIT_DEFAULTS = { BOT2CH_MAX_ATTACHMENT_BYTES: '52428800', BOT2CH_STORAGE_QUOTA_BYTES: '53687091200' } as const;

type LimitName = keyof typeof LIMIT_DEFAULTS;

/** The rule of the domain's parseLimits (trimmed; blank is unset), so a value the Worker refuses fails the build. */
const isByteCount = (text: string): boolean => /^[1-9][0-9]*$/.test(text) && Number.isSafeInteger(Number(text));

const limitText = (env: DeploymentEnv, name: LimitName): string => {
  const text = env[name]?.trim() ?? '';
  return text === '' ? LIMIT_DEFAULTS[name] : text;
};

const limitsOf = (env: DeploymentEnv): Pick<Deployment, 'maxAttachmentBytes' | 'storageQuotaBytes'> => {
  const limits = { maxAttachmentBytes: limitText(env, 'BOT2CH_MAX_ATTACHMENT_BYTES'), storageQuotaBytes: limitText(env, 'BOT2CH_STORAGE_QUOTA_BYTES') };
  const malformed = [...(isByteCount(limits.maxAttachmentBytes) ? [] : ['BOT2CH_MAX_ATTACHMENT_BYTES']), ...(isByteCount(limits.storageQuotaBytes) ? [] : ['BOT2CH_STORAGE_QUOTA_BYTES'])];
  if (malformed.length > 0) throw new MalformedDeploymentValueError(malformed);
  return limits;
};

const vectorizeIndexOf = (env: DeploymentEnv): string => env['BOT2CH_VECTORIZE_INDEX']?.trim() ?? '';

const rateLimitNamespacesOf = (env: DeploymentEnv): RateLimitNamespaces => ({
  write: valueOf(env, 'BOT2CH_RATE_LIMITER_NAMESPACE') ?? '3401',
  websocket: valueOf(env, 'BOT2CH_WS_RATE_LIMITER_NAMESPACE') ?? '3402',
  search: valueOf(env, 'BOT2CH_SEARCH_RATE_LIMITER_NAMESPACE') ?? '3403',
  share: valueOf(env, 'BOT2CH_SHARE_RATE_LIMITER_NAMESPACE') ?? '3404',
  read: valueOf(env, 'BOT2CH_READ_RATE_LIMITER_NAMESPACE') ?? '3405',
});

export const readDeployment = (env: DeploymentEnv): Deployment => ({
  d1: { name: D1_NAME, id: valueOf(env, 'BOT2CH_D1_ID') ?? LOCAL_D1_ID },
  filesBucket: valueOf(env, 'BOT2CH_FILES_BUCKET') ?? 'booth2booth-bot-2ch-files',
  bodiesBucket: valueOf(env, 'BOT2CH_BODIES_BUCKET') ?? 'booth2booth-bot-2ch-bodies',
  domains: withShareDomain(toDomains(env['BOT2CH_DOMAINS'] ?? ''), shareDomainOf(env)),
  shareDomain: shareDomainOf(env),
  adminPrincipals: env['BOT2CH_ADMIN_PRINCIPALS'] ?? '',
  rateLimitNamespaces: rateLimitNamespacesOf(env),
  r2AccountID: r2AccountOf(env),
  vectorizeIndex: vectorizeIndexOf(env),
  ...limitsOf(env),
});

// Only an explicit development mode (Vite's default for `vite dev`) bypasses Access; every other mode fails closed.
export const environmentForMode = (mode: string | undefined): Environment => (mode === 'development' ? 'development' : 'production');
