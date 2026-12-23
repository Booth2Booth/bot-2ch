// Whether the page is scrolled down far enough for 先頭へ, as an external store.

/** 先頭へ shows past this much scroll. */
export const FAR_DOWN_PX = 200;

export const isFarDown = (scrollY: number): boolean => scrollY > FAR_DOWN_PX;

/** Reads the window; the snapshot is a boolean, so a scroll re-renders only when it crosses the line. */
export const farDown = {
  getSnapshot: (): boolean => isFarDown(window.scrollY),
  /** A resize may move the page without a scroll of its own. */
  subscribe: (onChange: () => void): (() => void) => {
    window.addEventListener('scroll', onChange, { passive: true });
    window.addEventListener('resize', onChange, { passive: true });
    return () => {
      window.removeEventListener('scroll', onChange);
      window.removeEventListener('resize', onChange);
    };
  },
};
