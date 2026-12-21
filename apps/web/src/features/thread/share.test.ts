import { describe, expect, it, vi } from 'vitest';
import { postNoOfHash } from '../markdown/reply-anchor';
import { type LinkDeps, copyLink, linkDepsOf, linkNotice, postURL, shareLink, threadURL } from './share';

const here = { origin: 'https://bbs.example', pathname: '/dev/01ABC' };
const link = { title: 'スレタイ', url: 'https://bbs.example/dev/01ABC' };

const abort = (): DOMException => new DOMException('Share canceled', 'AbortError');

const deps = (overrides: Partial<LinkDeps> = {}): LinkDeps => ({
  share: undefined,
  writeText: vi.fn<(text: string) => Promise<void>>(async () => undefined),
  ...overrides,
});

describe('threadURL', () => {
  it('is the origin and the path of the page', () => {
    expect(threadURL(here)).toBe('https://bbs.example/dev/01ABC');
  });
});

describe('postURL', () => {
  it('adds the post anchor to the thread URL', () => {
    expect(postURL(here, 12)).toBe('https://bbs.example/dev/01ABC#res-12');
  });

  it('names the anchor the thread view jumps to on load', () => {
    expect(postNoOfHash(new URL(postURL(here, 7)).hash)).toBe(7);
  });
});

describe('shareLink', () => {
  it('opens the share sheet with the title and URL, without copying', async () => {
    const share = vi.fn<(data: ShareData) => Promise<void>>(async () => undefined);
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);

    expect(await shareLink(deps({ share, writeText }), link)).toBe('shared');
    expect(share).toHaveBeenCalledExactlyOnceWith({ title: 'スレタイ', url: 'https://bbs.example/dev/01ABC' });
    expect(writeText).not.toHaveBeenCalled();
  });

  it('is cancelled, without copying, when the reader closes the share sheet', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);

    expect(await shareLink(deps({ share: async () => Promise.reject(abort()), writeText }), link)).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  // jsdom's DOMException (and a DOMException from another frame) is not an instance of this realm's Error.
  it('is cancelled for an AbortError that is not an Error of this realm', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    const foreign = Object.assign(Object.create(null), { name: 'AbortError' });

    expect(await shareLink(deps({ share: async () => Promise.reject(foreign), writeText }), link)).toBe('cancelled');
    expect(writeText).not.toHaveBeenCalled();
  });

  it.each([null, 'AbortError'])('copies the URL when sharing fails with a non-object (%j)', async (reason) => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);

    expect(await shareLink(deps({ share: async () => Promise.reject(reason), writeText }), link)).toBe('copied');
    expect(writeText).toHaveBeenCalledOnce();
  });

  it('copies the URL when sharing fails for another reason', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);
    const share = async (): Promise<void> => Promise.reject(new DOMException('not allowed', 'NotAllowedError'));

    expect(await shareLink(deps({ share, writeText }), link)).toBe('copied');
    expect(writeText).toHaveBeenCalledExactlyOnceWith('https://bbs.example/dev/01ABC');
  });

  it('copies the URL where there is no share sheet, without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);

    expect(await shareLink(deps({ writeText }), link)).toBe('copied');
    expect(writeText).toHaveBeenCalledExactlyOnceWith('https://bbs.example/dev/01ABC');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('fails when the copy fails', async () => {
    expect(await shareLink(deps({ writeText: async () => Promise.reject(new Error('denied')) }), link)).toBe('failed');
  });
});

describe('copyLink', () => {
  it('writes the URL to the clipboard', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);

    expect(await copyLink(deps({ writeText }), 'https://bbs.example/dev/01ABC#res-3')).toBe('copied');
    expect(writeText).toHaveBeenCalledExactlyOnceWith('https://bbs.example/dev/01ABC#res-3');
  });

  it('fails when the clipboard refuses', async () => {
    expect(await copyLink(deps({ writeText: async () => Promise.reject(new Error('denied')) }), 'x')).toBe('failed');
  });

  it('fails where there is no clipboard, without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(await copyLink(deps({ writeText: undefined }), 'x')).toBe('failed');
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe('linkNotice', () => {
  it.each([
    ['copied', 'コピーしました'],
    ['failed', 'コピーできませんでした'],
    ['shared', ''],
    ['cancelled', ''],
  ] as const)('says %s as %j', (outcome, notice) => {
    expect(linkNotice(outcome)).toBe(notice);
  });
});

/** A screen whose primary pointer is coarse (a finger) or fine (a mouse); only the pointer query is asked. */
const pointer = (coarse: boolean) => ({
  matchMedia: vi.fn<(query: string) => { readonly matches: boolean }>((query) => ({ matches: query === '(pointer: coarse)' && coarse })),
});

const sharing = () => ({ share: vi.fn<(data?: ShareData) => Promise<void>>(async () => undefined) });

describe('linkDepsOf', () => {
  it('has neither where the navigator has neither', () => {
    expect(linkDepsOf({}, pointer(true))).toEqual({ share: undefined, writeText: undefined });
  });

  it('offers the share sheet on a touch screen', () => {
    expect(linkDepsOf(sharing(), pointer(true)).share).toBeTypeOf('function');
  });

  it('leaves the share sheet out where there is no matchMedia, so the press still copies', () => {
    expect(linkDepsOf(sharing(), {}).share).toBeUndefined();
  });

  it('leaves the share sheet out where the pointer is a mouse, so a PC copies', () => {
    const screen = pointer(false);

    expect(linkDepsOf(sharing(), screen).share).toBeUndefined();
    expect(screen.matchMedia).toHaveBeenCalledWith('(pointer: coarse)');
  });

  it('calls the navigator share and the clipboard on the navigator itself', async () => {
    const calls: unknown[] = [];
    const nav = {
      share(this: unknown, data?: ShareData): Promise<void> {
        calls.push(['share', this === nav, data]);
        return Promise.resolve();
      },
      clipboard: {
        writeText(this: unknown, text: string): Promise<void> {
          calls.push(['writeText', this === nav.clipboard, text]);
          return Promise.resolve();
        },
      },
    };
    const found = linkDepsOf(nav, pointer(true));

    await found.share?.(link);
    await found.writeText?.('u');

    expect(calls).toEqual([
      ['share', true, link],
      ['writeText', true, 'u'],
    ]);
  });
});
