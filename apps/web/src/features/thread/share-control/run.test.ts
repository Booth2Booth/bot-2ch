import { CancelledError } from '@tanstack/react-query';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { type ShareControlState, shareControlFrom } from './machine';
import { createShareControl, failureOf } from './run';
import type { ShareControlDeps } from './run';

const url = 'https://share.example/s/token';

const flush = async () => {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
};

const setup = (overrides: Partial<ShareControlDeps> = {}, initial?: ShareControlState) => {
  let calls: readonly string[] = [];
  const log = (entry: string) => {
    calls = [...calls, entry];
  };
  const deps: ShareControlDeps = {
    load: vi.fn<ShareControlDeps['load']>(async () => {
      log('load');
      return null;
    }),
    check: async () => deps.load(),
    publish: vi.fn<ShareControlDeps['publish']>(async () => {
      log('publish');
      return { url };
    }),
    revoke: vi.fn<ShareControlDeps['revoke']>(async (shown) => {
      log(`revoke ${shown}`);
    }),
    copy: vi.fn<ShareControlDeps['copy']>(async () => 'copied'),
    report: vi.fn<ShareControlDeps['report']>(),
    ...overrides,
  };
  return { driver: createShareControl(deps, initial), deps, calls: () => calls };
};

describe('failureOf', () => {
  it.each<[string, unknown, string]>([
    ['no share host', new ApiError(503, 'SHARE_UNAVAILABLE'), 'unavailable'],
    ['the thread is gone', new ApiError(404, 'THREAD_NOT_FOUND'), 'unavailable'],
    ['storage down for a moment', new ApiError(503, 'STORAGE_UNAVAILABLE'), 'failed'],
    ['a refused cross-site check', new ApiError(403, 'FORBIDDEN'), 'failed'],
    ['a banned viewer', new ApiError(403, 'PRINCIPAL_BANNED'), 'banned'],
    ['too many writes', new ApiError(429, 'RATE_LIMITED'), 'limited'],
    ['too many requests, said by something in front of the Worker', new ApiError(429, 'UNKNOWN'), 'limited'],
    ['a network failure', new TypeError('Failed to fetch'), 'failed'],
    ['something else that carries a 404 status', Object.assign(new Error('x'), { status: 404 }), 'failed'],
  ])('%s', (_name, error, expected) => {
    expect(failureOf(error)).toBe(expected);
  });
});

describe('createShareControl', () => {
  it('reads once on mount, then publishes, revokes the link it published and reads again, one request at a time', async () => {
    const { driver, deps, calls } = setup();

    driver.dispatch({ kind: 'mounted' });
    driver.dispatch({ kind: 'mounted' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'private' });

    driver.dispatch({ kind: 'pressed', button: 'publish' });
    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });

    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'private' });
    expect(calls()).toEqual(['load', 'publish', `revoke ${url}`, 'load']);
    expect(deps.publish).toHaveBeenCalledOnce();
  });

  it('opens on the live share the server already has', async () => {
    const { driver } = setup({ load: async () => ({ url }) });

    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });
  });

  it('hides when the status cannot be read', async () => {
    const { driver } = setup({ load: async () => Promise.reject(new ApiError(503, 'SHARE_UNAVAILABLE')) });

    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'unavailable' });
  });

  it.each([
    ['a server error', new ApiError(500, 'INTERNAL')],
    ['too many requests', new ApiError(429, 'RATE_LIMITED')],
  ])('waits for the focus after a read that failed with %s: it says nothing about the thread', async (_name, error) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { driver } = setup({ load: async () => Promise.reject(error) });

    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'unknown' });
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

    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });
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
    await flush();
    expect(driver.getState()).toEqual({ kind: 'failed', reason: 'failed', retry: { kind: 'publish', read: 'checked' } });

    fail = false;
    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });
    expect(publish).toHaveBeenCalledTimes(2);
  });

  it('keeps the share and the dialog after a failed revoke, and revokes on the next confirm', async () => {
    let fail = true;
    const revoke = vi.fn<ShareControlDeps['revoke']>(async () => (fail ? Promise.reject(new ApiError(503, 'STORAGE_UNAVAILABLE')) : undefined));
    let live: { readonly url: string } | null = { url };
    const { driver } = setup({ load: async () => live, revoke });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'failed', reason: 'failed', retry: { kind: 'revoke', url, link: 'offered' } });

    fail = false;
    live = null;
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'private' });
    expect(revoke.mock.calls).toEqual([[url], [url]]);
  });

  it('starts the copy inside the press, before the publish answers, and says it once', async () => {
    let answer: (share: { readonly url: string }) => void = () => undefined;
    const publish = async () => new Promise<{ readonly url: string }>((resolve) => (answer = resolve));
    let text: Promise<string> | undefined;
    const copy = vi.fn<ShareControlDeps['copy']>(async (url_) => {
      text = url_;
      await url_;
      return 'copied';
    });
    const { driver, deps } = setup({ publish, copy });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    driver.dispatch({ kind: 'pressed', button: 'publish' });
    // No await since the press: WebKit takes the clipboard write only inside the gesture.
    expect(copy).toHaveBeenCalledOnce();
    expect(driver.getState()).toEqual({ kind: 'publishing', request: 'sent' });

    answer({ url });
    await flush();
    await flush();
    expect(await text).toBe(url);
    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });
    expect(deps.report).toHaveBeenCalledExactlyOnceWith('copied');
  });

  it('stays public and says so when only the copy fails', async () => {
    const { driver, deps } = setup({ copy: async () => 'failed' });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });
    expect(deps.report).toHaveBeenCalledExactlyOnceWith('failed');
  });

  it('is public while the clipboard has not answered yet', async () => {
    const { driver, deps } = setup({ copy: async () => new Promise(() => undefined) });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'waiting' });
    expect(deps.report).not.toHaveBeenCalled();
  });

  it('never reports a copy of a failed publish', async () => {
    const { driver, deps } = setup({ publish: async () => Promise.reject(new TypeError('Failed to fetch')), copy: async () => 'copied' });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();
    await flush();

    expect(driver.getState()).toEqual({ kind: 'failed', reason: 'failed', retry: { kind: 'publish', read: 'checked' } });
    expect(deps.report).not.toHaveBeenCalled();
  });

  it('shows the newer link another reader published, after revoking the one on the page', async () => {
    const newer = 'https://share.example/s/newer';
    let live = url;
    const { driver, deps } = setup({ load: async () => ({ url: live }) });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    live = newer;
    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();

    expect(deps.revoke).toHaveBeenCalledExactlyOnceWith(url);
    expect(driver.getState()).toEqual({ kind: 'public', url: newer, copy: 'settled' });
  });

  it('does not call a revoke failed when only the read after it fails', async () => {
    const load = vi.fn<ShareControlDeps['load']>().mockResolvedValueOnce({ url }).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { driver } = setup({ load });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'unknown' });
  });

  it('starts at a public link it is given: mount and focus read nothing, and a revoke is what it sends first', async () => {
    const log = vi.fn<(request: string) => void>();
    const deps: ShareControlDeps = {
      load: async () => {
        log('load');
        return null;
      },
      check: async () => {
        log('check');
        return null;
      },
      publish: async () => {
        log('publish');
        return { url };
      },
      revoke: async (shown) => log(`revoke ${shown}`),
      copy: async () => {
        log('copy');
        return 'copied';
      },
      report: () => log('report'),
    };
    const driver = createShareControl(deps, { kind: 'public', url, copy: 'settled' });
    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });

    driver.dispatch({ kind: 'mounted' });
    driver.dispatch({ kind: 'focused' });
    await flush();
    expect([driver.getState(), log.mock.calls]).toEqual([{ kind: 'public', url, copy: 'settled' }, []]);

    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();
    expect([driver.getState(), log.mock.calls]).toEqual([{ kind: 'private' }, [[`revoke ${url}`], ['load']]]);
  });
});

describe('createShareControl after a revoke that got no answer', () => {
  it.each<[string, { readonly url: string } | null, ShareControlState]>([
    ['the link had ended', null, { kind: 'private' }],
    ['the link is still live', { url }, { kind: 'public', url, copy: 'settled' }],
  ])('checks the link when the dialog is cancelled, and not before: %s', async (_name, now, expected) => {
    const load = vi.fn<ShareControlDeps['load']>(async () => null);
    const check = vi.fn<ShareControlDeps['check']>(async () => now);
    const { driver } = setup({ load, check, revoke: async () => Promise.reject(new TypeError('Failed to fetch')) }, { kind: 'public', url, copy: 'settled' });
    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();
    expect(check).not.toHaveBeenCalled();

    driver.dispatch({ kind: 'pressed', button: 'cancel' });
    await flush();

    expect(driver.getState()).toEqual(expected);
    expect(check).toHaveBeenCalledOnce();
    expect(load).not.toHaveBeenCalled();
  });
});

describe('createShareControl after a publish that got no answer (issue #109)', () => {
  const lost = async () => Promise.reject(new TypeError('Failed to fetch'));

  it('shows the link when the publish had gone through', async () => {
    const { driver } = setup({ publish: lost, check: async () => ({ url }) }, { kind: 'private' });

    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });
  });

  it('keeps the failure when it had not, and looks again on focus: it may arrive after that read', async () => {
    let live: { readonly url: string } | null = null;
    const { driver } = setup({ publish: lost, check: async () => live }, { kind: 'private' });
    driver.dispatch({ kind: 'pressed', button: 'publish' });
    await flush();
    expect(driver.getState()).toEqual({ kind: 'failed', reason: 'failed', retry: { kind: 'publish', read: 'checked' } });

    live = { url };
    driver.dispatch({ kind: 'focused' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'public', url, copy: 'settled' });
  });
});

describe('createShareControl when a write of an earlier visit is over (issue #109)', () => {
  it.each<[string, ShareControlState, { readonly url: string } | null, ShareControlState]>([
    ['its revoke ended the link shown', { kind: 'public', url, copy: 'settled' }, null, { kind: 'private' }],
    ['its publish shared the thread', { kind: 'private' }, { url }, { kind: 'public', url, copy: 'settled' }],
  ])('reads the status again: %s', async (_name, initial, now, expected) => {
    const check = vi.fn<ShareControlDeps['check']>(async () => now);
    const { driver } = setup({ check }, initial);

    driver.dispatch({ kind: 'written', left: { kind: 'unknown' } });
    await flush();

    expect(driver.getState()).toEqual(expected);
    expect(check).toHaveBeenCalledOnce();
  });
});

describe('createShareControl from a cached status', () => {
  it.each<[string, string | null, { readonly url: string } | null, ShareControlState]>([
    ['published since', null, { url }, { kind: 'public', url, copy: 'settled' }],
    ['revoked since', url, null, { kind: 'private' }],
  ])('reads it once more on mount and shows what it is now: %s', async (_name, cached, now, expected) => {
    const load = vi.fn<ShareControlDeps['load']>(async () => now);
    const { driver } = setup({ load }, shareControlFrom(cached));
    expect(load).not.toHaveBeenCalled();

    driver.dispatch({ kind: 'mounted' });
    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual(expected);
    expect(load).toHaveBeenCalledOnce();
  });

  it('hides when the thread has no share host any more, without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    const { driver } = setup({ load: async () => Promise.reject(new ApiError(503, 'SHARE_UNAVAILABLE')) }, shareControlFrom(url));

    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'unavailable' });
    expect(warn).not.toHaveBeenCalled();
  });

  it('keeps the cached status and warns when the read fails on the way', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    const error = new TypeError('Failed to fetch');
    const { driver } = setup({ load: async () => Promise.reject(error) }, shareControlFrom(url));

    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'checking', url, request: 'lost' });
    expect(warn).toHaveBeenCalledExactlyOnceWith('[share-control] check', error);
  });

  it.each<[string, ShareControlState | undefined]>([
    ['the check of a cached status', shareControlFrom(url)],
    ['the first read', undefined],
  ])('sends %s again when another control cancels it, without a warning', async (_name, initial) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    warn.mockClear();
    const load = vi.fn<ShareControlDeps['load']>().mockRejectedValueOnce(new CancelledError()).mockResolvedValueOnce(null);
    const { driver } = setup({ load }, initial);

    driver.dispatch({ kind: 'mounted' });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'private' });
    expect(load).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not take a late check for the read after a revoke: the ended link stays gone', async () => {
    let answerCheck: (share: { readonly url: string }) => void = () => undefined;
    const held = new Promise<{ readonly url: string }>((resolve) => (answerCheck = resolve));
    const load = vi
      .fn<ShareControlDeps['load']>()
      .mockReturnValueOnce(held)
      .mockReturnValueOnce(new Promise(() => undefined));
    const { driver } = setup({ load }, shareControlFrom(url));
    driver.dispatch({ kind: 'mounted' });

    driver.dispatch({ kind: 'pressed', button: 'revoke' });
    driver.dispatch({ kind: 'pressed', button: 'confirm' });
    await flush();
    answerCheck({ url });
    await flush();

    expect(driver.getState()).toEqual({ kind: 'refreshing', request: 'sent' });
  });
});
