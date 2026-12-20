import type { DB } from '../../src/server/repositories/d1';

/** Wraps a DB so every D1 round trip is recorded: a batch is one, and so is each statement run alone. */
export const countingRoundTrips = (db: DB) => {
  let trips: readonly string[] = [];
  const d1 = db.$client;
  const statement = (inner: D1PreparedStatement): D1PreparedStatement =>
    new Proxy(inner, {
      get: (target, key, receiver) => {
        const value: unknown = Reflect.get(target, key, receiver);
        if (key === 'bind' && typeof value === 'function') return (...args: unknown[]) => statement(Reflect.apply(value, target, args) as D1PreparedStatement);
        if ((key === 'all' || key === 'first' || key === 'run' || key === 'raw') && typeof value === 'function') {
          return (...args: unknown[]) => {
            trips = [...trips, String(key)];
            return Reflect.apply(value, target, args) as unknown;
          };
        }
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  const counted = new Proxy(d1, {
    get: (target, key) => {
      if (key === 'prepare') return (query: string) => statement(target.prepare(query));
      if (key === 'batch')
        return async (statements: D1PreparedStatement[]) => {
          trips = [...trips, 'batch'];
          return target.batch(statements);
        };
      const value: unknown = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return { db: new Proxy(db, { get: (target, key) => (key === '$client' ? counted : Reflect.get(target, key)) }), trips: () => trips };
};
