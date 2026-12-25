import { parseLimits } from '@bot-2ch/domain/limits';
import { Result, err } from 'neverthrow';
import { describe, expect, it } from 'vitest';

import { environmentForMode, LOCAL_D1_ID, MalformedDeploymentValueError, readDeployment } from './deployment';

const attempt = <T>(read: () => T) => Result.fromThrowable(read)();

describe('readDeployment', () => {
  it('falls back to the generic names and the local D1 id when nothing is set', () => {
    expect(readDeployment({})).toEqual({
      d1: { name: 'booth2booth-bot-2ch', id: LOCAL_D1_ID },
      filesBucket: 'booth2booth-bot-2ch-files',
      bodiesBucket: 'booth2booth-bot-2ch-bodies',
      domains: [],
      shareDomain: '',
      adminPrincipals: '',
      rateLimitNamespaces: { write: '3401', websocket: '3402', search: '3403', share: '3404', read: '3405' },
      r2AccountID: '',
      maxAttachmentBytes: '52428800',
      storageQuotaBytes: '53687091200',
      vectorizeIndex: '',
    });
  });

  it('treats empty strings like unset values (unset CI secrets expand to "")', () => {
    expect(
      readDeployment({
        BOT2CH_D1_ID: '',
        BOT2CH_FILES_BUCKET: '',
        BOT2CH_BODIES_BUCKET: '',
        BOT2CH_DOMAINS: '',
        BOT2CH_ADMIN_PRINCIPALS: '',
        BOT2CH_RATE_LIMITER_NAMESPACE: '',
        BOT2CH_WS_RATE_LIMITER_NAMESPACE: '',
        BOT2CH_SEARCH_RATE_LIMITER_NAMESPACE: '',
        BOT2CH_SHARE_RATE_LIMITER_NAMESPACE: '',
        BOT2CH_READ_RATE_LIMITER_NAMESPACE: '',
        BOT2CH_SHARE_DOMAIN: '',
        BOT2CH_R2_ACCOUNT_ID: '',
        BOT2CH_MAX_ATTACHMENT_BYTES: '',
        BOT2CH_STORAGE_QUOTA_BYTES: '',
        BOT2CH_VECTORIZE_INDEX: '',
        CLOUDFLARE_ACCOUNT_ID: '',
      }),
    ).toEqual(readDeployment({}));
  });

  it('reads every deployment value from the environment', () => {
    expect(
      readDeployment({
        BOT2CH_D1_ID: 'd1-id',
        BOT2CH_FILES_BUCKET: 'files',
        BOT2CH_BODIES_BUCKET: 'bodies',
        BOT2CH_DOMAINS: 'bbs.example.com',
        BOT2CH_ADMIN_PRINCIPALS: 'a@example.com,b@example.com',
        BOT2CH_RATE_LIMITER_NAMESPACE: '2001',
        BOT2CH_WS_RATE_LIMITER_NAMESPACE: '2002',
        BOT2CH_SEARCH_RATE_LIMITER_NAMESPACE: '2003',
        BOT2CH_SHARE_RATE_LIMITER_NAMESPACE: '2004',
        BOT2CH_READ_RATE_LIMITER_NAMESPACE: '2005',
        BOT2CH_SHARE_DOMAIN: 'share.example.com',
        BOT2CH_R2_ACCOUNT_ID: 'r2-account',
        BOT2CH_MAX_ATTACHMENT_BYTES: '4096',
        BOT2CH_STORAGE_QUOTA_BYTES: '8192',
        BOT2CH_VECTORIZE_INDEX: ' posts ',
        CLOUDFLARE_ACCOUNT_ID: 'deploy-account',
      }),
    ).toEqual({
      d1: { name: 'booth2booth-bot-2ch', id: 'd1-id' },
      filesBucket: 'files',
      bodiesBucket: 'bodies',
      domains: ['bbs.example.com', 'share.example.com'],
      shareDomain: 'share.example.com',
      adminPrincipals: 'a@example.com,b@example.com',
      rateLimitNamespaces: { write: '2001', websocket: '2002', search: '2003', share: '2004', read: '2005' },
      r2AccountID: 'r2-account',
      maxAttachmentBytes: '4096',
      storageQuotaBytes: '8192',
      vectorizeIndex: 'posts',
    });
  });

  describe('the byte limits fail the build when malformed, so the Worker never falls back to the defaults', () => {
    it('trims a limit and treats whitespace alone as unset', () => {
      expect(readDeployment({ BOT2CH_MAX_ATTACHMENT_BYTES: ' 4096 ', BOT2CH_STORAGE_QUOTA_BYTES: '  ' })).toMatchObject({ maxAttachmentBytes: '4096', storageQuotaBytes: '53687091200' });
    });

    it.each([['abc'], ['0'], ['-1'], ['1.5'], ['012'], ['20GiB'], ['1e3'], ['9007199254740992']])('refuses %s, naming the variable and not the value', (bad) => {
      const read = () => readDeployment({ BOT2CH_MAX_ATTACHMENT_BYTES: bad });

      expect(read).toThrow(new MalformedDeploymentValueError(['BOT2CH_MAX_ATTACHMENT_BYTES']));
      expect(read).not.toThrow(bad);
    });

    it('names every malformed limit at once', () => {
      expect(() => readDeployment({ BOT2CH_MAX_ATTACHMENT_BYTES: 'x', BOT2CH_STORAGE_QUOTA_BYTES: 'y' })).toThrow(
        'BOT2CH_MAX_ATTACHMENT_BYTES, BOT2CH_STORAGE_QUOTA_BYTES must be positive integers (bytes)',
      );
    });

    it('throws a named error that carries the variable names', () => {
      const thrown = attempt(() => readDeployment({ BOT2CH_STORAGE_QUOTA_BYTES: 'y' })).mapErr((error) => (error instanceof MalformedDeploymentValueError ? [error.name, error.names] : error));

      expect(thrown).toEqual(err(['MalformedDeploymentValueError', ['BOT2CH_STORAGE_QUOTA_BYTES']]));
    });

    it('refuses a malformed quota alone', () => {
      expect(() => readDeployment({ BOT2CH_STORAGE_QUOTA_BYTES: '50GiB' })).toThrow(new MalformedDeploymentValueError(['BOT2CH_STORAGE_QUOTA_BYTES']));
    });

    // The Worker reads the same text with parseLimits: what the build lets through, the Worker parses to the same bytes.
    it.each([['1'], ['4096'], ['21474836480'], ['9007199254740991'], ['abc'], ['0'], ['012'], ['1e3'], ['9007199254740992'], [' 4096 '], ['  ']])('agrees with the Worker on %j', (raw) => {
      const atRuntime = parseLimits({ MAX_ATTACHMENT_BYTES: raw, STORAGE_QUOTA_BYTES: raw }).map((limits) => [limits.maxAttachmentBytes, limits.storageQuotaBytes]);
      const atBuild = attempt(() => readDeployment({ BOT2CH_MAX_ATTACHMENT_BYTES: raw, BOT2CH_STORAGE_QUOTA_BYTES: raw }));

      expect(atBuild.map((deployment) => [Number(deployment.maxAttachmentBytes), Number(deployment.storageQuotaBytes)]).unwrapOr('refused')).toEqual(atRuntime.unwrapOr('refused'));
    });
  });

  it('takes the R2 account from the deploy account when BOT2CH_R2_ACCOUNT_ID is unset', () => {
    expect(readDeployment({ CLOUDFLARE_ACCOUNT_ID: 'deploy-account' }).r2AccountID).toBe('deploy-account');
  });

  it('trims the share domain and treats whitespace alone as unset', () => {
    expect(readDeployment({ BOT2CH_SHARE_DOMAIN: ' share.example.com ' })).toMatchObject({ shareDomain: 'share.example.com', domains: ['share.example.com'] });
    expect(readDeployment({ BOT2CH_SHARE_DOMAIN: '  ', BOT2CH_DOMAINS: 'bbs.example.com' })).toMatchObject({ shareDomain: '', domains: ['bbs.example.com'] });
  });

  it('adds the share domain once, even when BOT2CH_DOMAINS already lists it', () => {
    expect(readDeployment({ BOT2CH_DOMAINS: 'bbs.example.com,share.example.com', BOT2CH_SHARE_DOMAIN: 'share.example.com' }).domains).toEqual(['bbs.example.com', 'share.example.com']);
  });

  it('splits domains on commas and drops blanks', () => {
    expect(readDeployment({ BOT2CH_DOMAINS: ' a.example.com , ,b.example.com,' }).domains).toEqual(['a.example.com', 'b.example.com']);
  });
});

describe('LOCAL_D1_ID', () => {
  // `cf d1 migrations apply --local` accepts only a UUID v4 (or 32 hex), and the local database is keyed by the id.
  it('is a UUID v4 so the local migrations can address it', () => {
    expect(LOCAL_D1_ID).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe('environmentForMode', () => {
  it('is development only in the development mode', () => {
    expect(environmentForMode('development')).toBe('development');
  });

  it.each([['production'], ['staging'], ['test'], [undefined]])('fails closed to production for %s', (mode) => {
    expect(environmentForMode(mode)).toBe('production');
  });
});
