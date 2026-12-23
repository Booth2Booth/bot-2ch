import { describe, expect, it, vi } from 'vitest';

import { openBrowser, openerFor, type Spawn } from './open-browser.ts';

const URL_WITH_QUERY = new URL('https://example.cloudflareaccess.com/authorize?a=1&b=2');

describe('openerFor', () => {
  it('uses open on macOS', () => {
    expect(openerFor('darwin', URL_WITH_QUERY)).toEqual({ command: 'open', args: [URL_WITH_QUERY.href] });
  });

  it('uses xdg-open on Linux and anything else', () => {
    expect(openerFor('linux', URL_WITH_QUERY)).toEqual({ command: 'xdg-open', args: [URL_WITH_QUERY.href] });
    expect(openerFor('freebsd', URL_WITH_QUERY)).toEqual({ command: 'xdg-open', args: [URL_WITH_QUERY.href] });
  });

  it('uses rundll32 on Windows, with the URL as one argument and no cmd', () => {
    expect(openerFor('win32', URL_WITH_QUERY)).toEqual({ command: 'rundll32', args: ['url.dll,FileProtocolHandler', URL_WITH_QUERY.href] });
  });
});

type Listener = (error: Error) => void;

/** Like an EventEmitter: an 'error' nobody listens for is thrown. */
const fakeSpawn = () => {
  let listeners: readonly { readonly event: string; readonly listener: Listener }[] = [];
  const unref = vi.fn<() => void>();
  const spawn = vi.fn<Spawn>(() => ({
    on: (event: 'error', listener: Listener) => {
      listeners = [...listeners, { event, listener }];
    },
    unref,
  }));
  const fail = (error: Error): void => {
    const handlers = listeners.filter((entry) => entry.event === 'error');
    if (handlers.length === 0) throw error;
    for (const entry of handlers) entry.listener(error);
  };
  return { spawn, unref, fail };
};

describe('openBrowser', () => {
  it('spawns the opener detached in the home directory, without a shell or stdio, and lets the process exit', () => {
    const fake = fakeSpawn();
    openBrowser(URL_WITH_QUERY, fake.spawn, 'darwin', '/home/u');
    expect(fake.spawn).toHaveBeenCalledExactlyOnceWith('open', [URL_WITH_QUERY.href], { detached: true, stdio: 'ignore', shell: false, cwd: '/home/u' });
    expect(fake.unref).toHaveBeenCalledOnce();
  });

  it('ignores an opener that fails later (no browser on the machine)', () => {
    const fake = fakeSpawn();
    openBrowser(URL_WITH_QUERY, fake.spawn, 'linux', '/home/u');
    expect(() => fake.fail(new Error('spawn xdg-open ENOENT'))).not.toThrow();
  });

  it('ignores a spawn that throws', () => {
    const spawn = vi.fn<Spawn>(() => {
      throw new Error('EPERM');
    });
    expect(() => openBrowser(URL_WITH_QUERY, spawn, 'linux', '/home/u')).not.toThrow();
  });
});
