import type { RefObject } from 'react';
import { lastVisibleIndex, postNoAt } from './position';

// The post number at the viewport's bottom edge as an external store: window scroll and resize and the list's own
// resizes (posts and gap pages coming in) measure it again, and subscribers hear only when it changes.

export type ReadingPosition = {
  readonly subscribe: (onChange: () => void) => () => void;
  readonly getSnapshot: () => number;
};

/** A post's number from its `aria-posinset` (ThreadView sets it on each post's <li>); none for a gap marker. */
const postNoOf = (element: Element | undefined): number | undefined => {
  const value = element?.getAttribute('aria-posinset');
  return value === null || value === undefined ? undefined : Number(value);
};

const measure = (list: HTMLOListElement | null): number => {
  if (list === null) return 0;
  const items = list.children;
  const index = lastVisibleIndex(items.length, (at) => items[at]?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY, window.innerHeight);
  return postNoAt(index, (at) => postNoOf(items[at]));
};

const observeResize = (element: Element | null, callback: () => void): (() => void) => {
  if (element === null || typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(callback);
  observer.observe(element);
  return () => observer.disconnect();
};

export const createReadingPosition = (list: RefObject<HTMLOListElement | null>): ReadingPosition => {
  let no = 0;

  const subscribe = (onChange: () => void): (() => void) => {
    const update = () => {
      const next = measure(list.current);
      if (next === no) return;
      no = next;
      onChange();
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    let removers: readonly (() => void)[] = [() => window.removeEventListener('scroll', update), () => window.removeEventListener('resize', update), observeResize(list.current, update)];
    update();
    return () => {
      const closing = removers;
      removers = [];
      for (const remove of closing) remove();
    };
  };

  return { subscribe, getSnapshot: () => no };
};
