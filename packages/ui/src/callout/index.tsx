import { useId, type ReactNode } from 'react';
import * as styles from './styles.css';

export type CalloutTone = 'info' | 'ok' | 'danger';

export type CalloutProps = {
  readonly tone: CalloutTone;
  /** The tone in words, shown beside the icon. */
  readonly toneLabel: string;
  readonly title?: string | undefined;
  readonly children: ReactNode;
};

const TONE_SHAPE: Readonly<Record<CalloutTone, ReactNode>> = {
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v6M12 7v.5" />
    </>
  ),
  ok: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 12.5l3 3 5-6" />
    </>
  ),
  danger: (
    <>
      <path d="M12 3L2 21h20L12 3z" />
      <path d="M12 10v5M12 18v.5" />
    </>
  ),
};

const ToneIcon = ({ tone }: { readonly tone: CalloutTone }): React.JSX.Element => (
  <svg className={styles.icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="square" aria-hidden="true" focusable="false">
    {TONE_SHAPE[tone]}
  </svg>
);

export const Callout = ({ tone, toneLabel, title, children }: CalloutProps): React.JSX.Element => {
  const headingID = useId();
  return (
    <div role="note" aria-labelledby={headingID} className={styles.root} data-tone={tone}>
      <div className={styles.heading}>
        <ToneIcon tone={tone} />
        <span id={headingID} className={styles.headingText}>
          <span className={styles.toneLabel}>{toneLabel}</span>
          {title !== undefined && <> {title}</>}
        </span>
      </div>
      <div className={styles.body}>{children}</div>
    </div>
  );
};
