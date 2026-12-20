import { type CSSProperties, type RefObject, useMemo, useState, useSyncExternalStore } from 'react';
import { ProgressBar, type ProgressBarRenderProps } from 'react-aria-components';
import { readingValue } from './position';
import { createReadingPosition, type ReadingHost } from './store';
import * as styles from './styles.css';

const serverSnapshot = (): number => 0;

const observeResize = (element: Element | null, callback: () => void): (() => void) => {
  if (element === null || typeof ResizeObserver === 'undefined') return () => undefined;
  const observer = new ResizeObserver(callback);
  observer.observe(element);
  return () => observer.disconnect();
};

/** The window and the thread's list: scroll, resize and the list's own resizes (posts and gap pages coming in). */
const browserHost = (list: RefObject<HTMLOListElement | null>): ReadingHost => ({
  list: () => list.current,
  viewportHeight: () => window.innerHeight,
  watch: (update) => {
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update, { passive: true });
    const stopResize = observeResize(list.current, update);
    return () => {
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
      stopResize();
    };
  },
});

/** The filled part, scaled by the read fraction (0..1). */
const Fill = ({ fraction }: { readonly fraction: number }) => {
  const style = useMemo(() => ({ '--reading-progress': String(fraction) }) as CSSProperties, [fraction]);
  // oxlint-disable-next-line react/forbid-dom-props -- CSS custom property is the only bridge for the measured fraction
  return <div className={styles.fill} style={style} />;
};

const renderBar = ({ percentage = 0, valueText }: ProgressBarRenderProps) => (
  <>
    <div className={styles.track}>
      <Fill fraction={percentage / 100} />
    </div>
    <span className={styles.label} lang="en">
      {valueText}
    </span>
  </>
);

type Props = {
  /** The thread's <ol>: each post's <li> carries its number in `aria-posinset`. */
  readonly list: RefObject<HTMLOListElement | null>;
  /** The thread's post count. */
  readonly total: number;
};

/** How far the reader is through the thread, by post number; owns its scroll subscription so the list stays still. */
export const ReadingProgress = ({ list, total }: Props) => {
  const [position] = useState(() => createReadingPosition(browserHost(list)));
  const no = useSyncExternalStore(position.subscribe, position.getSnapshot, serverSnapshot);
  const value = readingValue(no, total);
  return (
    <ProgressBar className={styles.root} aria-label="Reading progress" value={value} maxValue={Math.max(total, 1)} valueLabel={`${value} / ${total}`}>
      {renderBar}
    </ProgressBar>
  );
};
