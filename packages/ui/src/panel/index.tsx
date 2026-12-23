import { useId, type ReactNode } from 'react';
import * as styles from './styles.css';

export type PanelProps = {
  readonly title: string;
  readonly children: ReactNode;
};

/** A titled box. A group, not a region: many of them in one post would crowd the landmarks. */
export const Panel = ({ title, children }: PanelProps): React.JSX.Element => {
  const titleID = useId();
  return (
    // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role -- a <fieldset> is for form controls
    <div role="group" aria-labelledby={titleID} className={styles.root}>
      <div id={titleID} className={styles.title}>
        {title}
      </div>
      <div className={styles.body}>{children}</div>
    </div>
  );
};
