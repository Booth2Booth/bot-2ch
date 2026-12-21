import { postElementID } from '../markdown/reply-anchor';

// Links for a reader without a URL bar (the installed PWA): the page's own URL, shared or copied.

/** The part of `window.location` a link is built from; hash and search are left out. */
export type PageLocation = { readonly origin: string; readonly pathname: string };

/** What the browser offers; either may be missing (no share sheet on most desktops, no clipboard off HTTPS). */
export type LinkDeps = {
  readonly share: ((data: ShareData) => Promise<void>) | undefined;
  readonly writeText: ((text: string) => Promise<void>) | undefined;
};

export type LinkOutcome = 'shared' | 'cancelled' | 'copied' | 'failed';

/** The slice of `navigator` read here. */
type LinkNavigator = {
  readonly share?: (data?: ShareData) => Promise<void>;
  readonly clipboard?: { readonly writeText: (text: string) => Promise<void> };
};

export const threadURL = (location: PageLocation): string => `${location.origin}${location.pathname}`;

export const postURL = (location: PageLocation, no: number): string => `${threadURL(location)}#${postElementID(no)}`;

/** The slice of `window` read here: whether the primary pointer is a finger. */
type PointerMedia = { readonly matchMedia?: (query: string) => { readonly matches: boolean } };

/** False where matchMedia is missing: the press copies instead of throwing. */
const isCoarse = (media: PointerMedia): boolean => typeof media.matchMedia === 'function' && media.matchMedia('(pointer: coarse)').matches;

/**
 * The share sheet only on a touch screen (a PC copies, even where it has one). Methods are called on the navigator
 * itself (both need their `this`).
 */
export const linkDepsOf = (nav: LinkNavigator, media: PointerMedia): LinkDeps => {
  const { share, clipboard } = nav;
  return {
    share: share !== undefined && isCoarse(media) ? async (data) => share.call(nav, data) : undefined,
    writeText: clipboard === undefined ? undefined : async (text) => clipboard.writeText(text),
  };
};

/** By name, not `instanceof`: a DOMException from another realm is not this realm's Error. */
const isAbort = (error: unknown): boolean => typeof error === 'object' && error !== null && 'name' in error && error.name === 'AbortError';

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

/** The share sheet where there is one; a cancel is the reader's, any other failure falls back to the clipboard. */
export const shareLink = async (deps: LinkDeps, link: { readonly title: string; readonly url: string }): Promise<LinkOutcome> => {
  if (deps.share === undefined) return copyLink(deps, link.url);
  try {
    await deps.share({ title: link.title, url: link.url });
    return 'shared';
  } catch (error) {
    if (isAbort(error)) return 'cancelled';
    console.warn('[share] share', error);
    return copyLink(deps, link.url);
  }
};

/** What the status says after a press; nothing when the share sheet took over. */
export const linkNotice = (outcome: LinkOutcome): string => {
  switch (outcome) {
    case 'copied':
      return 'コピーしました';
    case 'failed':
      return 'コピーできませんでした';
    case 'shared':
    case 'cancelled':
      return '';
    default: {
      const _exhaustive: never = outcome;
      return _exhaustive;
    }
  }
};
