import { farDown } from '../floating-actions/far-down';

// Whether the page's title has gone under the thread's bar, as an external store.

export const TITLE_ID = 'thread-title';
export const BAR_ID = 'thread-bar';

export const isPassed = (titleBottom: number | undefined, barBottom: number | undefined): boolean => titleBottom !== undefined && barBottom !== undefined && titleBottom < barBottom;

const bottomOf = (id: string): number | undefined => document.getElementById(id)?.getBoundingClientRect().bottom;

/** The snapshot is a boolean, so a scroll re-renders only when the title crosses the bar. */
export const titlePassed = {
  getSnapshot: (): boolean => isPassed(bottomOf(TITLE_ID), bottomOf(BAR_ID)),
  subscribe: farDown.subscribe,
};
