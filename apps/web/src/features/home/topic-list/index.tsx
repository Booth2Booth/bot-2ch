import type { EpochMillis } from '@bot-2ch/domain/model';
import { type Topic, remainingOf } from '@bot-2ch/domain/thread-topic';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { memo, useId, useMemo } from 'react';
import { useApiClient } from '../../api/api-context';
import { topicsQueryOptions } from '../../api/queries';
import * as styles from './styles.css';
import { TOPICS_HEADING, remainingWords } from './words';

type TopicRowProps = { readonly topic: Topic; readonly now: EpochMillis };

const TopicRow = memo(({ topic: { board, threadID, title, ask, endsAt, postCount }, now }: TopicRowProps) => {
  const params = useMemo(() => ({ board, threadId: threadID }), [board, threadID]);
  return (
    <li className={styles.row}>
      <Link className={styles.title} to="/$board/$threadId" params={params}>
        <span className={styles.clipped}>{title}</span>
      </Link>
      <p className={styles.detail}>
        <span className={styles.clipped}>{ask}</span>
        <span className={styles.facts}>
          {' '}
          ・ {remainingWords(remainingOf(now, endsAt))} ・ {postCount}レス
        </span>
      </p>
    </li>
  );
});
TopicRow.displayName = 'TopicRow';

/**
 * What an admin wants talked about now. An extra of the top page: nothing at all, not even an error, without a topic
 * to show. What is left of each counts from the answer's `now`, so SSR and hydration agree.
 */
export const TopicBlock = () => {
  const client = useApiClient();
  const headingID = useId();
  const { data } = useQuery(topicsQueryOptions(client));
  if (data === undefined || data.topics.length === 0) return null;
  return (
    <section className={styles.root} aria-labelledby={headingID}>
      <h2 className={styles.heading} id={headingID}>
        {TOPICS_HEADING}
      </h2>
      <ul className={styles.list}>
        {data.topics.map((topic) => (
          <TopicRow key={topic.id} topic={topic} now={data.now} />
        ))}
      </ul>
    </section>
  );
};
