export const SHOWN_INTERVAL_MS = 3_600_000;

type Page = Pick<EventTarget, 'addEventListener' | 'removeEventListener'> & { readonly visibilityState: DocumentVisibilityState };

/** Runs when the page is shown again (a pinned tab, an installed app), at most hourly; answers how to stop. */
export const onShown = (page: Page, now: () => number, run: () => void): (() => void) => {
  let last = now();
  const listener = () => {
    if (page.visibilityState !== 'visible' || now() - last < SHOWN_INTERVAL_MS) return;
    last = now();
    run();
  };
  page.addEventListener('visibilitychange', listener);
  return () => page.removeEventListener('visibilitychange', listener);
};
