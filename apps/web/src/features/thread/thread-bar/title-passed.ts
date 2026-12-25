import { farDown } from '../floating-actions/far-down';

// Whether the page's title has gone under the thread's bar, as an external store.

export const TITLE_ID = 'thread-title';
export const BAR_ID = 'thread-bar';

/** NaN for one that is not on the page: nothing is over or under it. */
const bottomOf = (id: string): number => document.getElementById(id)?.getBoundingClientRect().bottom ?? Number.NaN;

/** The snapshot is a boolean, so a scroll re-renders only when the title crosses the bar. */
export const titlePassed = {
  getSnapshot: (): boolean => bottomOf(TITLE_ID) < bottomOf(BAR_ID),
  subscribe: farDown.subscribe,
};
