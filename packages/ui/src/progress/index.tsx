import type { CSSProperties } from 'react';
import { Label, ProgressBar } from 'react-aria-components';
import * as styles from './styles.css';

export type ProgressProps = {
  readonly label: string;
  /** 0 to 100. */
  readonly percent: number;
  /** The reading in words, written beside the label. */
  readonly valueText: string;
};

const fillWidth = (percent: number): CSSProperties => ({ '--progress-fill': `${percent}%` }) as CSSProperties;

export const Progress = ({ label, percent, valueText }: ProgressProps): React.JSX.Element => (
  <ProgressBar className={styles.root} value={percent} valueLabel={valueText}>
    <div className={styles.heading}>
      <Label className={styles.label}>{label}</Label>
      <span className={styles.value}>{valueText}</span>
    </div>
    <div className={styles.track}>
      <div
        className={styles.fill}
        data-part="fill"
        // oxlint-disable-next-line react/forbid-dom-props -- passes a CSS custom property; the width is data
        style={fillWidth(percent)}
      />
    </div>
  </ProgressBar>
);
