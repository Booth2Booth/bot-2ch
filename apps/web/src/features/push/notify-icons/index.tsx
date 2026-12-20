import type { ReactNode } from 'react';
import * as styles from './styles.css';

/** Drawn on a 24 grid with the current color; the control around it carries the name, so each svg is aria-hidden. */
const Svg = ({ children }: { readonly children: ReactNode }) => (
  <svg className={styles.root} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    {children}
  </svg>
);

const BELL = 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9';
const CLAPPER = 'M10.3 21a1.94 1.94 0 0 0 3.4 0';

export type BellLook = 'on' | 'off' | 'blocked';

/** On is a filled bell, off a bell struck through, blocked the struck bell with a lock: the shape tells them apart, not the color. */
export const BellIcon = ({ look }: { readonly look: BellLook }) => (
  <Svg>
    <path d={BELL} fill={look === 'on' ? 'currentColor' : 'none'} />
    <path d={CLAPPER} />
    {look === 'on' ? null : <path d="M3 3l18 18" />}
    {look === 'blocked' ? (
      <>
        <rect x="14" y="16" width="9" height="7" rx="1.5" fill="currentColor" strokeWidth="1" />
        <path d="M16.5 16v-1.5a2 2 0 0 1 4 0V16" strokeWidth="1.5" />
      </>
    ) : null}
  </Svg>
);

export const WarningIcon = () => (
  <Svg>
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
  </Svg>
);

/** Safari's share button: a box with an arrow out of its top. */
export const ShareIcon = () => (
  <Svg>
    <path d="M8 10H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8a2 2 0 0 0-2-2h-2" />
    <path d="M16 6l-4-4-4 4" />
    <path d="M12 2v13" />
  </Svg>
);

/** The share sheet's "add to home screen": a plus in a rounded square. */
export const AddToHomeIcon = () => (
  <Svg>
    <rect x="3" y="3" width="18" height="18" rx="4" />
    <path d="M12 8v8" />
    <path d="M8 12h8" />
  </Svg>
);

/** The installed app on the home screen: an app tile with the board's lines of posts. */
export const AppIcon = () => (
  <Svg>
    <rect x="3" y="3" width="18" height="18" rx="5" fill="currentColor" />
    <path className={styles.cutout} d="M7.5 9h9M7.5 12h9M7.5 15h5" />
  </Svg>
);

export const NextIcon = () => (
  <Svg>
    <path d="M9 6l6 6-6 6" />
  </Svg>
);
