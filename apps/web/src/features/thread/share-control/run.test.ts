import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { createShareControl, failureOf } from './run';
import type { ShareControlDeps } from './run';

const url = 'https://share.example/s/token';

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

const setup = (overrides: Partial<ShareControlDeps> = {}) => {
  let calls: readonly string[] = [];
  const log = (entry: string) => {
    calls = [...calls, entry];
  };
  const deps: ShareControlDeps = {
    load: vi.fn<ShareControlDeps['load']>(async () => {
      log('load');
      return null;
    }),
    publish: vi.fn<ShareControlDeps['publish']>(async () => {
      log('publish');
      return { url };
    }),
    revoke: vi.fn<ShareControlDeps['revoke']>(async () => {
      log('revoke');
    }),
    ...overrides,
  };
  return { driver: createShareControl(deps), deps, calls: () => calls };
};

describe('failureOf', () => {
  it.each<[string, unknown, string]>([
    ['no share host', new ApiError(503, 'SHARE_UNAVAILABLE'), 'unavailable'],
    ['the thread is gone', new ApiError(404, 'THREAD_NOT_FOUND'), 'unavailable'],
    ['storage down for a moment', new ApiError(503, 'STORAGE_UNAVAILABLE'), 'failed'],
    ['a refused cross-site check', new ApiError(403, 'FORBIDDEN'), 'failed'],
    ['a network failure', new TypeError('Failed to fetch'), 'failed'],
    ['something else that carries a 404 status', Object.assign(new Error('x'), { status: 404 }), 'failed'],
  ])('%s', (_name, error, expected) => {
    expect(failureOf(error)).toBe(expected);
  });
});

describe('createShareControl', () => {
  it('reads once on mount, then publishes and revokes one request at a time', async () => {
    const { driver, deps, calls } = setup();

    driver.dispatch({ kind: 'mounted' });
    driver.dispatch({ kind: 'mounted' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'private' });

    driver.dispatch({ kind: 'pressed', button: 'publish' });
    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'public', url });

    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'private' });
    expect(calls()).toEqual(['load', 'publish', 'revoke']);
    expect(deps.publish).toHaveBeenCalledOnce();
  });

  it('opens on the live share the server already has', async () => {
    const { driver } = setup({ load: async () => ({ url }) });

    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'public', url });
  });

  it('hides when the status cannot be read', async () => {
    const { driver } = setup({ load: async () => Promise.reject(new ApiError(503, 'SHARE_UNAVAILABLE')) });

    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'unavailable' });
  });

  it('reads the status again on focus after a transient failure, and not after a 503', async () => {
    let fail = true;
    const load = vi.fn<ShareControlDeps['load']>(async () => (fail ? Promise.reject(new TypeError('Failed to fetch')) : { url }));
    const { driver } = setup({ load });
    driver.dispatch({ kind: 'mounted' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'unknown' });

    fail = false;
    driver.dispatch({ kind: 'focused' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'public', url });
    expect(load).toHaveBeenCalledTimes(2);
    driver.dispatch({ kind: 'focused' });
    await flush();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('sends the publish again after a failure (the server answers the same share)', async () => {
    let fail = true;
    const publish = vi.fn<ShareControlDeps['publish']>(async () => (fail ? Promise.reject(new TypeError('Failed to fetch')) : { url }));
    const { driver } = setup({ publish });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'failed', retry: { kind: 'publish' } });

    fail = false;
    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'public', url });
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('keeps the share and the dialog after a failed revoke, and revokes on the next confirm', async () => {
    let fail = true;
    const revoke = vi.fn<ShareControlDeps['revoke']>(async () => (fail ? Promise.reject(new ApiError(503, 'STORAGE_UNAVAILABLE')) : undefined));
    const { driver } = setup({ load: async () => ({ url }), revoke });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'failed', retry: { kind: 'revoke', url } });

    fail = false;
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'private' });
    expect(revoke).toHaveBeenCalledTimes(2);
  });

  it('starts at a public link it is given: mount and focus read nothing, and a revoke is its only request', async () => {
    const log = vi.fn<(request: string) => void>();
    const deps: ShareControlDeps = {
      load: async () => {
        log('load');
        return null;
      },
      publish: async () => {
        log('publish');
        return { url };
      },
      revoke: async () => log('revoke'),
    };
    const driver = createShareControl(deps, { kind: 'public', url });
    expect(driver.getState()).toEqual({ kind: 'public', url });

    driver.dispatch({ kind: 'mounted' });
    driver.dispatch({ kind: 'focused' });
    await flush();
    expect([driver.getState(), log.mock.calls]).toEqual([{ kind: 'public', url }, []]);

    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();
    expect([driver.getState(), log.mock.calls]).toEqual([{ kind: 'private' }, [['revoke']]]);
  });
});
