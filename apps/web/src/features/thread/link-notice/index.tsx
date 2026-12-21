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

/** Says what a share or copy press did, then clears it. The context holds only the stable report, so posts never re-render for the message. */
export const LinkNoticeProvider = ({ children }: { readonly children: ReactNode }) => {
  const [notice, setNotice] = useState('');
  const timer = useRef<number | undefined>(undefined);
  const report = useCallback<ReportLink>((outcome) => {
    window.clearTimeout(timer.current);
    const message = linkNotice(outcome);
    setNotice(message);
    timer.current = message === '' ? undefined : window.setTimeout(() => setNotice(''), NOTICE_MS);
  }, []);
  useEffect(
    () =>
      // USEEFFECT_JUSTIFICATION: clears the pending hide timer (an imperative browser timer) when the view goes away
      () =>
        window.clearTimeout(timer.current),
    [],
  );
  return (
    <LinkNoticeContext value={report}>
      {children}
      {/* Always mounted, so the polite live region is there before the message lands in it. */}
      <output className={styles.root} aria-live="polite" data-link-notice="">
        {notice === '' ? null : <span className={styles.bubble}>{notice}</span>}
      </output>
    </LinkNoticeContext>
  );
};

export const useReportLink = (): ReportLink => {
  const report = use(LinkNoticeContext);
  if (report === undefined) throw new MissingLinkNoticeError();
  return report;
};
