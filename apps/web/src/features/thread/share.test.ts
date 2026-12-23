import { afterEach, describe, expect, it, vi } from 'vitest';
import { postNoOfHash } from '../markdown/reply-anchor';
import { type LinkDeps, copyLink, copyPromised, browserLinkDeps, linkDepsOf, linkNotice, postURL, threadURL } from './share';

const here = { origin: 'https://bbs.example', pathname: '/dev/01ABC' };
const URL_ = 'https://bbs.example/s/token';

const deps = (overrides: Partial<LinkDeps> = {}): LinkDeps => ({
  writeText: vi.fn<(text: string) => Promise<void>>(async () => undefined),
  writePromised: undefined,
  ...overrides,
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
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

describe('copyLink', () => {
  it('writes the URL to the clipboard', async () => {
    const writeText = vi.fn<(text: string) => Promise<void>>(async () => undefined);

    expect(await copyLink(deps({ writeText }), 'https://bbs.example/dev/01ABC#res-3')).toBe('copied');
    expect(writeText).toHaveBeenCalledExactlyOnceWith('https://bbs.example/dev/01ABC#res-3');
  });

  it('fails when the clipboard refuses, with the reason in the console', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const denied = new Error('denied');

    expect(await copyLink(deps({ writeText: async () => Promise.reject(denied) }), 'x')).toBe('failed');
    expect(warn).toHaveBeenCalledExactlyOnceWith('[share] copy', denied);
  });

  it('fails where there is no clipboard, without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    expect(await copyLink(deps({ writeText: undefined }), 'x')).toBe('failed');
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('copyPromised', () => {
  it('starts the write at once, before the text is known', async () => {
    let resolve: (text: string) => void = () => undefined;
    const text = new Promise<string>((done) => (resolve = done));
    const writePromised = vi.fn<(pending: Promise<string>) => Promise<void>>(async (pending) => void (await pending));
    const writeText = vi.fn<(value: string) => Promise<void>>(async () => undefined);

    const outcome = copyPromised(deps({ writePromised, writeText }), text);
    expect(writePromised).toHaveBeenCalledExactlyOnceWith(text);

    resolve(URL_);
    expect(await outcome).toBe('copied');
    expect(writeText).not.toHaveBeenCalled();
  });

  it('writes the text once it is known where a promised write is missing', async () => {
    const writeText = vi.fn<(value: string) => Promise<void>>(async () => undefined);

    expect(await copyPromised(deps({ writeText }), Promise.resolve(URL_))).toBe('copied');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL_);
  });

  it.each<[string, () => Promise<void>]>([
    ['refuses the promise (a ClipboardItem that takes only a Blob)', async () => Promise.reject(new TypeError('not a Blob'))],
    [
      'throws at once',
      () => {
        throw new TypeError('not a Blob');
      },
    ],
  ])('falls back to the text where the write %s', async (_name, writePromised) => {
    const writeText = vi.fn<(value: string) => Promise<void>>(async () => undefined);

    expect(await copyPromised(deps({ writePromised, writeText }), Promise.resolve(URL_))).toBe('copied');
    expect(writeText).toHaveBeenCalledExactlyOnceWith(URL_);
  });

  it('fails when both writes are refused', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const refuse = async (): Promise<void> => Promise.reject(new Error('denied'));

    expect(await copyPromised(deps({ writePromised: refuse, writeText: refuse }), Promise.resolve(URL_))).toBe('failed');
  });

  it('fails without a write or a warning when the text never comes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const writeText = vi.fn<(value: string) => Promise<void>>(async () => undefined);
    const text = Promise.reject<string>(new Error('publish failed'));

    expect(await copyPromised(deps({ writePromised: async (pending) => void (await pending), writeText }), text)).toBe('failed');
    expect(writeText).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('linkNotice', () => {
  it.each([
    ['copied', 'コピーしました'],
    ['failed', 'コピーできませんでした'],
  ] as const)('says %s as %j', (outcome, notice) => {
    expect(linkNotice(outcome)).toBe(notice);
  });
});

const pendingText = () => {
  let reject: (error: Error) => void = () => undefined;
  const promise = new Promise<string>((_resolve, fail) => (reject = fail));
  return { promise, reject: (error: Error) => reject(error) };
};

/** Records what a ClipboardItem is made of; jsdom and node have none. */
class FakeItem {
  constructor(readonly data: Record<string, Promise<Blob>>) {}
}

describe('browserLinkDeps', () => {
  const clipboard = { writeText: async () => undefined, write: async () => undefined };

  it("uses the page's clipboard and ClipboardItem", () => {
    vi.stubGlobal('navigator', { clipboard });
    vi.stubGlobal('ClipboardItem', FakeItem);

    const found = browserLinkDeps();

    expect([typeof found.writeText, typeof found.writePromised]).toEqual(['function', 'function']);
  });

  it('has no promised write in a browser without ClipboardItem', () => {
    vi.stubGlobal('navigator', { clipboard });

    const found = browserLinkDeps();

    expect([typeof found.writeText, found.writePromised]).toEqual(['function', undefined]);
  });
});

describe('linkDepsOf', () => {
  it('fails the promised write when the browser refuses it', async () => {
    const refused = new Error('refused');
    const clipboard = { writeText: async () => undefined, write: async () => Promise.reject(refused) };

    await expect(linkDepsOf({ clipboard }, FakeItem).writePromised?.(Promise.resolve(URL_))).rejects.toBe(refused);
  });

  it('has neither where there is no clipboard (off HTTPS)', () => {
    expect(linkDepsOf({}, FakeItem)).toStrictEqual({ writeText: undefined, writePromised: undefined });
  });

  it('writes text through the clipboard itself, which needs its this', async () => {
    let calls: readonly unknown[] = [];
    const clipboard = {
      writeText(this: unknown, text: string): Promise<void> {
        calls = [...calls, [this === clipboard, text]];
        return Promise.resolve();
      },
    };

    await linkDepsOf({ clipboard }, FakeItem).writeText?.('u');

    expect(calls).toEqual([[true, 'u']]);
  });

  it('has no promised write without ClipboardItem or clipboard.write', () => {
    const writeText = async (): Promise<void> => undefined;

    expect(linkDepsOf({ clipboard: { writeText, write: async () => undefined } }, undefined).writePromised).toBeUndefined();
    expect(linkDepsOf({ clipboard: { writeText } }, FakeItem).writePromised).toBeUndefined();
  });

  it('writes one plain-text item whose promise resolves to a Blob (Chrome before 133 takes no string)', async () => {
    let written: readonly unknown[] = [];
    const clipboard = {
      writeText: async (): Promise<void> => undefined,
      write(this: unknown, items: readonly unknown[]): Promise<void> {
        written = [...written, this === clipboard, ...items];
        return Promise.resolve();
      },
    };

    await linkDepsOf({ clipboard }, FakeItem).writePromised?.(Promise.resolve(URL_));

    const [onClipboard, item, ...rest] = written;
    expect([onClipboard, rest]).toEqual([true, []]);
    if (!(item instanceof FakeItem)) throw new Error('no ClipboardItem was written');
    expect(Object.keys(item.data)).toEqual(['text/plain']);
    const blob = await item.data['text/plain'];
    expect(blob?.type).toBe('text/plain');
    expect(await blob?.text()).toBe(URL_);
  });

  it('leaves no unhandled rejection behind when the text never comes', async () => {
    const unhandled = vi.fn<(reason: unknown) => void>();
    process.on('unhandledRejection', unhandled);
    const clipboard = { writeText: async (): Promise<void> => undefined, write: async (): Promise<void> => undefined };
    const { promise: text, reject } = pendingText();

    await linkDepsOf({ clipboard }, FakeItem).writePromised?.(text);
    reject(new Error('publish failed'));
    await new Promise((resolve) => setTimeout(resolve, 5));
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
  });
});
