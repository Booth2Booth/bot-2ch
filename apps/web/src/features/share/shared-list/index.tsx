import type { EpochMillis } from '@bot-2ch/domain/model';
import { useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { memo, useCallback, useEffect, useId, useMemo, useRef } from 'react';
import type { PublishedThread } from '../../../server/services/types';
import { useApiClient } from '../../api/api-context';
import { sharesQueryOptions } from '../../api/queries';
import { formatDayTime, formatPostedAt, isoOf } from '../../format';
import { LinkNoticeProvider } from '../../thread/link-notice';
import { PublicActions, usePublishedControl } from '../../thread/share-control';
import { type SharesAnswer, forgetShare, rereadShare } from '../cache';
import * as styles from './styles.css';

type SharedRowProps = { readonly share: PublishedThread; readonly now: EpochMillis; readonly onRowFocus: (url: string) => void };

const SharedRow = memo(({ share, now, onRowFocus }: SharedRowProps) => {
  const { threadID, board, title, url, publishedAt } = share;
  const titleID = useId();
  const queryClient = useQueryClient();
  const handleRevoked = useCallback(async () => forgetShare(queryClient, url), [queryClient, url]);
  const client = useApiClient();
  const handleCheck = useCallback(async () => rereadShare(queryClient, sharesQueryOptions(client), url), [queryClient, client, url]);
  const { state, dispatch } = usePublishedControl({ threadID, url, onRevoked: handleRevoked, onCheck: handleCheck });
  // React bubbles the dialog's focus here too: the dialog is this row's, though it is drawn over the page.
  const handleFocus = useCallback(() => onRowFocus(url), [onRowFocus, url]);
  const params = useMemo(() => ({ board, threadId: threadID }), [board, threadID]);
  const thread = useMemo(() => ({ title, titleID }), [title, titleID]);
  return (
    <li className={styles.row} onFocus={handleFocus}>
      <div className={styles.main}>
        <Link id={titleID} className={styles.title} to="/$board/$threadId" params={params}>
          {title}
        </Link>
        <p className={styles.meta}>
          /{board}/ ・{' '}
          <time dateTime={isoOf(publishedAt)} title={formatPostedAt(publishedAt)}>
            {formatDayTime(publishedAt, now)}
          </time>{' '}
          に公開
        </p>
      </div>
      <div className={styles.actions}>
        <PublicActions state={state} dispatch={dispatch} thread={thread} />
      </div>
    </li>
  );
});
SharedRow.displayName = 'SharedRow';

/** The row that had the focus is gone (revoked here or elsewhere): the list takes it, so the reader keeps their place. */
const useFocusAfterRemoval = (shares: readonly PublishedThread[]) => {
  const section = useRef<HTMLElement>(null);
  const focusedURL = useRef<string | undefined>(undefined);
  const handleRowFocus = useCallback((url: string) => {
    focusedURL.current = url;
  }, []);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: imperative DOM focus, for when the focused control was removed with its row
    const url = focusedURL.current;
    if (url === undefined || shares.some((share) => share.url === url)) return;
    focusedURL.current = undefined;
    if (document.activeElement === document.body) section.current?.focus({ preventScroll: true });
  }, [shares]);
  return { section, handleRowFocus };
};

const NO_SHARES: readonly PublishedThread[] = [];

type SharedRowsProps = { readonly answer: SharesAnswer; readonly now: EpochMillis; readonly onRowFocus: (url: string) => void };

const SharedRows = ({ answer, now, onRowFocus }: SharedRowsProps) => {
  if (answer.kind === 'unavailable') return <p className={styles.note}>この掲示板では公開リンクを使えません。公開用のホストが設定されていません。</p>;
  if (answer.shares.length === 0) return <p className={styles.note}>公開中のスレはありません。スレの見出しの「…」にある「外部に公開」で公開すると、ここに並びます。</p>;
  return (
    <>
      <ul className={styles.list}>
        {answer.shares.map((share) => (
          <SharedRow key={share.url} share={share} now={now} onRowFocus={onRowFocus} />
        ))}
      </ul>
      {answer.truncated ? <p className={styles.note}>新しく公開した {answer.shares.length} 件だけを表示しています。</p> : null}
    </>
  );
};

/** Every thread with a live public link, newest publication first, whoever published it. Times count from the fetch, as in the hot list. */
export const SharedList = () => {
  const client = useApiClient();
  const { data, dataUpdatedAt } = useSuspenseQuery(sharesQueryOptions(client));
  const { section, handleRowFocus } = useFocusAfterRemoval(data.kind === 'listed' ? data.shares : NO_SHARES);
  return (
    <LinkNoticeProvider>
      <section ref={section} aria-label="公開中のスレ" tabIndex={-1}>
        <SharedRows answer={data} now={dataUpdatedAt} onRowFocus={handleRowFocus} />
      </section>
    </LinkNoticeProvider>
  );
};

export const SharedListSkeleton = () => <p className={styles.note}>公開中のスレを読み込んでいます…</p>;
