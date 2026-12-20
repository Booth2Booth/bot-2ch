import { describe, expect, it, vi } from 'vitest';

import { openBrowser, openerFor, type Spawn } from './open-browser.ts';

const URL_WITH_QUERY = new URL('https://team.cloudflareaccess.com/authorize?a=1&b=2');

describe('openerFor', () => {
  it('uses open on macOS', () => {
    expect(openerFor('darwin', URL_WITH_QUERY)).toEqual({ command: 'open', args: [URL_WITH_QUERY.href], verbatim: false });
  });

  it('uses xdg-open on Linux and anything else', () => {
    expect(openerFor('linux', URL_WITH_QUERY)).toEqual({ command: 'xdg-open', args: [URL_WITH_QUERY.href], verbatim: false });
    expect(openerFor('freebsd', URL_WITH_QUERY)).toEqual({ command: 'xdg-open', args: [URL_WITH_QUERY.href], verbatim: false });
  });

  it('quotes the URL for cmd /c start on Windows, so an & does not cut it', () => {
    expect(openerFor('win32', URL_WITH_QUERY)).toEqual({ command: 'cmd', args: ['/c', 'start', '""', `"${URL_WITH_QUERY.href}"`], verbatim: true });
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
  it('spawns the opener detached, without a shell or stdio, and lets the process exit', () => {
    const fake = fakeSpawn();
    openBrowser(URL_WITH_QUERY, fake.spawn, 'darwin');
    expect(fake.spawn).toHaveBeenCalledExactlyOnceWith('open', [URL_WITH_QUERY.href], { detached: true, stdio: 'ignore', shell: false, windowsVerbatimArguments: false });
    expect(fake.unref).toHaveBeenCalledOnce();
  });

  it('passes the verbatim flag on Windows', () => {
    const fake = fakeSpawn();
    openBrowser(URL_WITH_QUERY, fake.spawn, 'win32');
    expect(fake.spawn.mock.calls[0]?.[2]).toEqual({ detached: true, stdio: 'ignore', shell: false, windowsVerbatimArguments: true });
  });

  it('ignores an opener that fails later (no browser on the machine)', () => {
    const fake = fakeSpawn();
    openBrowser(URL_WITH_QUERY, fake.spawn, 'linux');
    expect(() => fake.fail(new Error('spawn xdg-open ENOENT'))).not.toThrow();
  });

  it('ignores a spawn that throws', () => {
    const spawn = vi.fn<Spawn>(() => {
      throw new Error('EPERM');
    });
    expect(() => openBrowser(URL_WITH_QUERY, spawn, 'linux')).not.toThrow();
  });
});
