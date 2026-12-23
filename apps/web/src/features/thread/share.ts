import { postElementID } from '../markdown/reply-anchor';

// Links for a reader without a URL bar (the installed PWA): the page's own URL or the public link, copied.

/** The part of `window.location` a link is built from; hash and search are left out. */
export type PageLocation = { readonly origin: string; readonly pathname: string };

/** What the browser offers; there is no clipboard off HTTPS. */
export type LinkDeps = {
  readonly writeText: ((text: string) => Promise<void>) | undefined;
  /** Starts the write now with a text that comes later; missing without ClipboardItem. */
  readonly writePromised: ((text: Promise<string>) => Promise<void>) | undefined;
};

export type LinkOutcome = 'copied' | 'failed';

type ItemConstructor<Item> = new (data: Record<string, Promise<Blob>>) => Item;

/** The slice of `navigator` read here. */
type LinkNavigator<Item> = {
  readonly clipboard?: { readonly writeText: (text: string) => Promise<void>; readonly write?: (items: Item[]) => Promise<void> };
};

export const threadURL = (location: PageLocation): string => `${location.origin}${location.pathname}`;

export const postURL = (location: PageLocation, no: number): string => `${threadURL(location)}#${postElementID(no)}`;

const PLAIN = 'text/plain';

/** A Blob, not the string: Chrome takes a promise of a string only from 133 (MDN browser-compat-data). */
const blobOf = async (text: Promise<string>): Promise<Blob> => new Blob([await text], { type: PLAIN });

/** Takes a rejection the browser may never read: it can refuse the write before it looks at the item. */
const silenced = async (promise: Promise<unknown>): Promise<void> => {
  try {
    await promise;
  } catch {
    // copyPromised reads the same rejection from the text itself.
  }
};

/** Methods are called on the clipboard itself (they need their `this`). */
export const linkDepsOf = <Item>({ clipboard }: LinkNavigator<Item>, Item: ItemConstructor<Item> | undefined): LinkDeps => {
  if (clipboard === undefined) return { writeText: undefined, writePromised: undefined };
  return {
    writeText: async (text) => clipboard.writeText(text),
    writePromised:
      Item === undefined || clipboard.write === undefined
        ? undefined
        : async (text) => {
            const blob = blobOf(text);
            void silenced(blob);
            await clipboard.write?.([new Item({ [PLAIN]: blob })]);
          },
  };
};

/** This page's clipboard; read in a press, never on the server. */
export const browserLinkDeps = (): LinkDeps => linkDepsOf(navigator, typeof ClipboardItem === 'undefined' ? undefined : ClipboardItem);

export const copyLink = async (deps: LinkDeps, url: string): Promise<LinkOutcome> => {
  if (deps.writeText === undefined) return 'failed';
  try {
    await deps.writeText(url);
    return 'copied';
  } catch (error) {
    console.warn('[share] copy', error);
    return 'failed';
  }
};

const isWritten = async (deps: LinkDeps, text: Promise<string>): Promise<boolean> => {
  if (deps.writePromised === undefined) return false;
  try {
    await deps.writePromised(text);
    return true;
  } catch {
    return false;
  }
};

const textOrNothing = async (text: Promise<string>): Promise<string | undefined> => {
  try {
    return await text;
  } catch {
    return undefined;
  }
};

/**
 * Copies a text a request has yet to answer. The write starts before anything is awaited: WebKit refuses one outside
 * the press. Where the promised write is missing or refused, the text is written once it is known.
 */
export const copyPromised = async (deps: LinkDeps, text: Promise<string>): Promise<LinkOutcome> => {
  const written = isWritten(deps, text);
  const url = await textOrNothing(text);
  if (url === undefined) return 'failed';
  return (await written) ? 'copied' : copyLink(deps, url);
};

/** What the status says after a press. */
export const linkNotice = (outcome: LinkOutcome): string => {
  switch (outcome) {
    case 'copied':
      return 'コピーしました';
    case 'failed':
      return 'コピーできませんでした';
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
};
