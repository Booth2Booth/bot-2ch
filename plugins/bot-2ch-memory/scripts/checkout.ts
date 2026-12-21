/** Where a turn ran: its branch (null on a detached HEAD) and the HEAD commit. */
export type Checkout = { readonly branch: string | null; readonly sha: string };

/** Which posts recall shows: all of them, or those the current checkout can see. */
export type View = { readonly kind: 'all' } | { readonly kind: 'scoped'; readonly current: string; readonly live: ReadonlySet<string>; readonly isAncestor: (sha: string) => boolean };

const SHA = /^[0-9a-f]{7,40}$/;
const FOOTER_LINE = /^<sub>(.*)<\/sub>$/;
const SEPARATOR = ' · ';
// session, agent and model come before it; an older footer has only those three.
const CHECKOUT_SEGMENT = 3;

export const isSHA = (text: string): boolean => SHA.test(text);

/** `branch@sha`, or the sha alone on a detached HEAD. */
export const formatCheckout = (checkout: Checkout): string => (checkout.branch === null ? checkout.sha : `${checkout.branch}@${checkout.sha}`);

// A branch may hold an @, a sha never does: the last @ splits them. Detached is the sha alone, or `@sha` as earlier versions wrote it.
export const parseCheckout = (segment: string): Checkout | null => {
  if (isSHA(segment)) return { branch: null, sha: segment };
  const at = segment.lastIndexOf('@');
  const sha = segment.slice(at + 1);
  if (at < 0 || !isSHA(sha)) return null;
  const branch = segment.slice(0, at);
  return { branch: branch === '' ? null : branch, sha };
};

const footerOf = (body: string): string | undefined =>
  body
    .split(/\r?\n/)
    .map((line) => FOOTER_LINE.exec(line)?.[1])
    .findLast((inner) => inner !== undefined);

export const checkoutOfBody = (body: string): Checkout | null => {
  const segment = footerOf(body)?.split(SEPARATOR).slice(CHECKOUT_SEGMENT).at(-1);
  return segment === undefined ? null : parseCheckout(segment);
};

/** Another branch that still exists here: only HEAD's history can tell whether its post is merged. */
export const isOtherLiveBranch = (checkout: Checkout, current: string, live: ReadonlySet<string>): boolean => checkout.branch !== null && checkout.branch !== current && live.has(checkout.branch);

export const isVisible = (checkout: Checkout | null, view: View): boolean => {
  if (checkout === null) return true;
  switch (view.kind) {
    case 'all':
      return true;
    case 'scoped':
      return !isOtherLiveBranch(checkout, view.current, view.live) || view.isAncestor(checkout.sha);
    default: {
      const _exhaustive: never = view;
      return _exhaustive;
    }
  }
};
