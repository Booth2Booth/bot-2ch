import type { ReactNode, SVGProps } from 'react';
import { cx } from '#styled/css';
import * as styles from './styles.css';

// The icon set of naporin0624/ui: a 24 grid, a 2-unit line, square caps and mitred joins. Only the icons in use are here;
// 先頭へ, 戻る, the funnel, the periods, the bells and the home-screen steps are not in that set and are drawn to match it.

export type IconProps = Omit<SVGProps<SVGSVGElement>, 'children' | 'width' | 'height'> & {
  /** Rendered size in px, 16 for a callout. Left out, it is what the icon button around it sets, or 12. */
  readonly size?: number;
};

type Glyph = { readonly line?: ReactNode; readonly fill?: ReactNode };

const createIcon = (glyph: Glyph) => {
  const Icon = ({ size, className, ...props }: IconProps): React.JSX.Element => {
    const filled = glyph.line === undefined;
    return (
      <svg
        width={size ?? 12}
        height={size ?? 12}
        className={cx(size === undefined && styles.icon, className)}
        viewBox="0 0 24 24"
        fill={filled ? 'currentColor' : 'none'}
        stroke={filled ? 'none' : 'currentColor'}
        strokeWidth={filled ? undefined : 2}
        strokeLinecap={filled ? undefined : 'square'}
        strokeLinejoin={filled ? undefined : 'miter'}
        aria-hidden="true"
        focusable="false"
        {...props}
      >
        {glyph.line}
        {glyph.fill}
      </svg>
    );
  };
  return Icon;
};

const line = (children: ReactNode) => createIcon({ line: children });
const solid = (children: ReactNode) => createIcon({ fill: children });

// Navigation
export const ChevronLeftIcon = line(<path d="M15 6L9 12L15 18" />);
export const ChevronRightIcon = line(<path d="M9 6L15 12L9 18" />);
export const MenuIcon = line(<path d="M4 6H20 M4 12H20 M4 18H20" />);

export const MoreIcon = line(
  <>
    <circle cx="5" cy="12" r="1" />
    <circle cx="12" cy="12" r="1" />
    <circle cx="19" cy="12" r="1" />
  </>,
);
export const LinkIcon = line(
  <>
    <path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71" />
    <path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" />
  </>,
);
/** An arrow down to the bottom line, where the newest post is. */
export const LatestIcon = line(
  <>
    <path d="M12 4v12" />
    <path d="M6 10l6 6 6-6" />
    <path d="M5 20h14" />
  </>,
);
/** LatestIcon turned over: an arrow up to the top line. */
export const TopIcon = line(
  <>
    <path d="M12 20V8" />
    <path d="M6 14l6-6 6 6" />
    <path d="M5 4h14" />
  </>,
);
export const ExternalLinkIcon = line(
  <>
    <path d="M14 4h6v6" />
    <path d="M20 4l-9 9" />
    <path d="M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5" />
  </>,
);
export const BackIcon = line(<path d="M20 12H5 M11 6L5 12L11 18" />);

// Actions
export const CloseIcon = line(<path d="M6 6L18 18 M18 6L6 18" />);
export const SearchIcon = line(
  <>
    <circle cx="10" cy="10" r="6" />
    <path d="M15 15L20 20" />
  </>,
);
/** A funnel, for narrowing the list below. */
export const FilterIcon = line(<path d="M4 5H20L14 13V20L10 18V13Z" />);
export const TrashIcon = line(
  <>
    <path d="M3 6H21 M9 6V3H15V6" />
    <path d="M6 6V21H18V6 M10 10V17 M14 10V17" />
  </>,
);
/** A folder with an arrow into it: something goes to another place. */
export const MoveIcon = line(<path d="M3 4H9L11 7H21V20H3Z M8 13.5H15 M12.5 10.5L15.5 13.5L12.5 16.5" />);
/** A speech bubble with an exclamation: what is to be talked about now. */
export const TopicIcon = line(<path d="M3 4H21V17H11L6 21V17H3Z M12 7.5V11 M12 14H12.01" />);
export const ShareIcon = line(
  <>
    <path d="M12 3v12" />
    <path d="M7 8l5-5 5 5" />
    <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
  </>,
);

// View
export const GridIcon = line(<path d="M4 4H10V10H4Z M14 4H20V10H14Z M4 14H10V20H4Z M14 14H20V20H14Z" />);
const GLOBE = (
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 3a13.5 13.5 0 0 1 0 18a13.5 13.5 0 0 1 0-18" />
    <path d="M3 12h18" />
  </>
);
export const PersonIcon = line(
  <>
    <circle cx="12" cy="7" r="4" />
    <path d="M4 21v-2a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4v2" />
  </>,
);
export const GlobeIcon = line(GLOBE);
export const GlobeOffIcon = line(
  <>
    {GLOBE}
    <path d="M3 3l18 18" />
  </>,
);

// Status
const BELL = 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9';
const CLAPPER = 'M10.3 21a1.94 1.94 0 0 0 3.4 0';
/** On is a filled bell, off a bell struck through, blocked a bell with a lock: the shape tells them apart, not the colour. */
export const BellOnIcon = line(
  <>
    <path d={BELL} fill="currentColor" />
    <path d={CLAPPER} />
  </>,
);
export const BellOffIcon = line(
  <>
    <path d={BELL} />
    <path d={CLAPPER} />
    <path d="M3 3l18 18" />
  </>,
);
export const BellBlockedIcon = line(
  <>
    <path d={BELL} />
    <path d={CLAPPER} />
    <path d="M3 3l18 18" />
    <rect x="14" y="16" width="9" height="7" fill="currentColor" strokeWidth="1" />
    <path d="M16.5 16v-1.5a2 2 0 0 1 4 0V16" strokeWidth="1.5" />
  </>,
);
export const WarningIcon = line(
  <>
    <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
  </>,
);
export const HistoryIcon = line(
  <>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7V12L16 14" />
  </>,
);
// The periods of /hot.
export const HourglassIcon = line(<path d="M6 3H18 M6 21H18 M7 3V7L17 17V21 M17 3V7L7 17V21" />);
export const SunIcon = line(
  <>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5V5 M12 19V21.5 M2.5 12H5 M19 12H21.5 M5.3 5.3L7 7 M17 17L18.7 18.7 M5.3 18.7L7 17 M17 7L18.7 5.3" />
  </>,
);
export const CalendarIcon = line(<path d="M4 5H20V20H4Z M4 10H20 M8 3V6 M16 3V6" />);
export const HotIcon = line(<path d="M12 22c4 0 7-2.7 7-6.8 0-4.2-3.3-7-4.5-10.2-.4 2.2-1.6 3.6-3 4.3.2-2.6-.8-5.5-3-7.3.2 3.3-3.5 6.1-3.5 10.9C5 19.3 8 22 12 22z" />);

// Home-screen steps (iOS)
/** Safari's share button: a box with an arrow out of its top. */
export const SafariShareIcon = line(<path d="M8 10H4V22H20V10H16 M8 6L12 2L16 6 M12 2V15" />);
/** The share sheet's "add to home screen": a plus in a square. */
export const AddToHomeIcon = line(<path d="M3 3H21V21H3Z M12 8V16 M8 12H16" />);
/** The installed app: a tile with the board's lines of posts cut out of it. */
export const AppIcon = solid(<path fillRule="evenodd" d="M2 2H22V22H2Z M6 7H18V9H6Z M6 11H18V13H6Z M6 15H13V17H6Z" />);
