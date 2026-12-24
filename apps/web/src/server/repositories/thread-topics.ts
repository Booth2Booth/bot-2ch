import type { TopicID } from '@bot-2ch/domain/thread-topic';
import type { DB } from './d1';
import { fromStorage, prepare } from './d1';
import type { ActiveTopic, TopicRepository } from './ports';
import type { Fragment } from './sql';
import { activeTopicsSQL, endTopicSQL, setTopicSQL } from './thread-topics-sql';

type ActiveTopicRow = Omit<ActiveTopic, 'joined'> & { readonly joined: number | null };

const toActiveTopic = ({ joined, ...topic }: ActiveTopicRow): ActiveTopic => ({ ...topic, joined: joined === null ? null : joined === 1 });

export const createTopicRepository = (db: DB): TopicRepository => {
  const d1 = db.$client;
  const statement = ({ sql, binds }: Fragment): D1PreparedStatement => prepare(d1, sql, binds);
  return {
    active: (now, trip) => fromStorage(statement(activeTopicsSQL(now, trip ?? null)).all<ActiveTopicRow>()).map(({ results }) => results.map(toActiveTopic)),
    set: (topic, by, now) => fromStorage(d1.batch<{ id: TopicID }>(setTopicSQL(topic, by, now).map(statement))).map(([, inserted]) => inserted?.results[0]?.id ?? null),
    end: (id, by, now) => fromStorage(d1.batch(endTopicSQL(id, by, now).map(statement))).map(([, found]) => found?.results.length === 1),
  };
};
