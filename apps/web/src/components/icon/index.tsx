import type { ReactNode } from 'react';
import * as styles from './styles.css';

/** Drawn on a 24 grid with the current color; the control around it carries the name, so each svg is aria-hidden. */
const Svg = ({ children }: { readonly children: ReactNode }) => (
  <svg className={styles.root} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

/** Hot: a flame, for the threads with the most going on. */
export const HotIcon = () => (
  <Svg>
    <path d="M12 22c4 0 7-2.7 7-6.8 0-4.2-3.3-7-4.5-10.2-.4 2.2-1.6 3.6-3 4.3.2-2.6-.8-5.5-3-7.3.2 3.3-3.5 6.1-3.5 10.9C5 19.3 8 22 12 22z" />
  </Svg>
);

export const SearchIcon = () => (
  <Svg>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-4-4" />
  </Svg>
);

/** Latest: an arrow down to the bottom line, where the newest post is. */
export const LatestIcon = () => (
  <Svg>
    <path d="M12 4v12" />
    <path d="M6 10l6 6 6-6" />
    <path d="M5 20h14" />
  </Svg>
);
