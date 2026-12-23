import type { ReactNode } from 'react';
import * as styles from './styles.css';

export type BadgeTone = 'neutral' | 'accent' | 'ok' | 'danger';

export type BadgeProps = {
  /** Only adds colour: the label has to say the status. */
  readonly tone?: BadgeTone | undefined;
  readonly children: ReactNode;
};

export const Badge = ({ tone = 'neutral', children }: BadgeProps): React.JSX.Element => (
  <span className={styles.root} data-tone={tone}>
    {children}
  </span>
);
