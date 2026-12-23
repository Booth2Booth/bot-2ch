import type { ReactNode } from 'react';
import * as styles from './styles.css';

/** md beside a control's edge; sm inside a small text chip. */
export type IconSize = 'md' | 'sm';

/** Drawn on a 24 grid with the current color; the control around it carries the name, so each svg is aria-hidden. */
const Svg = ({ size = 'md', children }: { readonly size?: IconSize; readonly children: ReactNode }) => (
  <svg className={styles.root} data-size={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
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

/** Recent: a clock, for the order that puts the most recent post first (not LatestIcon, the jump to the newest post). */
export const RecentIcon = () => (
  <Svg>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </Svg>
);

/** Filter: a funnel, for narrowing the list below. */
export const FilterIcon = () => (
  <Svg>
    <path d="M4 5h16l-6 8v6l-4-2v-4z" />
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

/** To the top: an arrow up to the top line, 最新へ turned over. */
export const TopIcon = () => (
  <Svg>
    <path d="M12 20V8" />
    <path d="M6 14l6-6 6 6" />
    <path d="M5 4h14" />
  </Svg>
);

/** Back: an arrow to the left. */
export const BackIcon = () => (
  <Svg>
    <path d="M20 12H5" />
    <path d="M11 6l-6 6 6 6" />
  </Svg>
);

/** Share: an arrow up out of a tray, the shape the share sheets use. */
export const ShareIcon = () => (
  <Svg>
    <path d="M12 3v12" />
    <path d="M7 8l5-5 5 5" />
    <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </Svg>
);

/** More: three dots, for a menu of less frequent actions. */
export const MoreIcon = () => (
  <Svg>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </Svg>
);

const GlobeLines = () => (
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 3a13.5 13.5 0 0 1 0 18a13.5 13.5 0 0 1 0-18" />
    <path d="M3 12h18" />
  </>
);

/** Public: a globe, for a thread anyone on the web can open. */
export const GlobeIcon = ({ size }: { readonly size?: IconSize }) => (
  <Svg size={size}>
    <GlobeLines />
  </Svg>
);

/** Stop publishing: the globe struck through. */
export const GlobeOffIcon = () => (
  <Svg>
    <GlobeLines />
    <path d="M3 3l18 18" />
  </Svg>
);

/** Delete: a bin with its lid. */
export const TrashIcon = () => (
  <Svg>
    <path d="M4 7h16" />
    <path d="M9 7V4h6v3" />
    <path d="M6 7l1 13h10l1-13" />
    <path d="M10 11v5" />
    <path d="M14 11v5" />
  </Svg>
);

/** Link: two chain links, for copying a URL. */
export const LinkIcon = () => (
  <Svg>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </Svg>
);
