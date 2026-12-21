import { type ReactNode, createContext, use, useCallback, useEffect, useRef, useState } from 'react';
import { type LinkOutcome, linkNotice } from '../share';
import * as styles from './styles.css';

/** Long enough to read, short enough not to sit over the posts. */
export const NOTICE_MS = 3000;

type ReportLink = (outcome: LinkOutcome) => void;

const LinkNoticeContext = createContext<ReportLink | undefined>(undefined);

export class MissingLinkNoticeError extends Error {
  override readonly name = 'MissingLinkNoticeError';

  constructor() {
    super('useReportLink needs a LinkNoticeProvider above it');
  }
}

type Notice = { readonly text: string; readonly id: number };

/** Says what a share or copy press did, then clears it. The context holds only the stable report, so posts never re-render for the message. */
export const LinkNoticeProvider = ({ children }: { readonly children: ReactNode }) => {
  // `id` counts reports: the same text again lands in a new node, so the live region says it again.
  const [notice, setNotice] = useState<Notice>({ text: '', id: 0 });
  const timer = useRef<number | undefined>(undefined);
  // False once unmounted: a copy that finishes after that must not arm the timer again.
  const mounted = useRef(false);
  const report = useCallback<ReportLink>((outcome) => {
    if (!mounted.current) return;
    window.clearTimeout(timer.current);
    const text = linkNotice(outcome);
    setNotice((previous) => ({ text, id: previous.id + 1 }));
    timer.current = text === '' ? undefined : window.setTimeout(() => setNotice((previous) => ({ ...previous, text: '' })), NOTICE_MS);
  }, []);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: tracks mount (StrictMode remounts) and clears the pending hide timer, an imperative browser timer
    mounted.current = true;
    return () => {
      mounted.current = false;
      window.clearTimeout(timer.current);
    };
  }, []);
  return (
    <LinkNoticeContext value={report}>
      {children}
      {/* Always mounted, so the polite live region is there before the message lands in it. */}
      <output className={styles.root} aria-live="polite">
        {notice.text === '' ? null : (
          <span key={notice.id} className={styles.bubble}>
            {notice.text}
          </span>
        )}
      </output>
    </LinkNoticeContext>
  );
};

export const useReportLink = (): ReportLink => {
  const report = use(LinkNoticeContext);
  if (report === undefined) throw new MissingLinkNoticeError();
  return report;
};
