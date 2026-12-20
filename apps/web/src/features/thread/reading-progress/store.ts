import { lastVisibleIndex, postNoAt } from './position';

// The post number at the viewport's bottom edge as an external store. The host says when to measure again (scroll,
// resize, the list's own resizes) and gives the list and the viewport; subscribers hear only when the number changes.

/** What the store reads of a list item (an <li>: a post carries its number in `aria-posinset`, a gap marker none). */
export type ReadingItem = {
  readonly getBoundingClientRect: () => { readonly top: number };
  readonly getAttribute: (name: string) => string | null;
};

export type ReadingHost = {
  readonly list: () => { readonly children: ArrayLike<ReadingItem> } | null;
  readonly viewportHeight: () => number;
  /** Calls `update` whenever the place may have moved; returns the stop. */
  readonly watch: (update: () => void) => () => void;
};

export type ReadingPosition = {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly getSnapshot: () => number;
};

const postNoOf = (item: ReadingItem): number | undefined => {
  const value = item.getAttribute('aria-posinset');
  return value === null ? undefined : Number(value);
};

const measure = (host: ReadingHost): number => {
  const list = host.list();
  if (list === null) return 0;
  const items = Array.from(list.children);
  const index = lastVisibleIndex(
    items.map((item) => item.getBoundingClientRect().top),
    host.viewportHeight(),
  );
  return postNoAt(
    index,
    items.map((item) => postNoOf(item)),
  );
};

export const createReadingPosition = (host: ReadingHost): ReadingPosition => {
  let no = 0;

  const subscribe = (onChange: () => void): (() => void) => {
    const update = () => {
      const next = measure(host);
      if (next === no) return;
      no = next;
      onChange();
    };
    let stops: readonly (() => void)[] = [host.watch(update)];
    update();
    return () => {
      const closing = stops;
      stops = [];
      for (const stop of closing) stop();
    };
  };

  return { subscribe, getSnapshot: () => no };
};
