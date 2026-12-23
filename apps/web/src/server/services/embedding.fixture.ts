import { okAsync } from 'neverthrow';
import type { PostVector, SemanticIndex, VectorMatch } from '../repositories/ports';

// A stand-in for the model and the index: a text is the sum of its topics, so texts about one topic are close even
// when they share no word. The real model is checked by scripts/semantic-eval.ts.

const TOPICS: readonly (readonly string[])[] = [
  ['映像が壊れ', 'グリッチ', 'データモッシュ'],
  ['断られた提案', '却下された案', '再提案'],
  ['夜中', '静音時間', '読み上げ'],
];

export const topicVector = (text: string): readonly number[] => [...TOPICS.map((words) => (words.some((word) => text.includes(word)) ? 1 : 0)), 0.1];

const dot = (a: readonly number[], b: readonly number[]): number => a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);
const cosine = (a: readonly number[], b: readonly number[]): number => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));

type Metadata = PostVector['metadata'];
type NearestFilter = Parameters<SemanticIndex['nearest']>[1];

const within = (at: number, { from = 0, to = Infinity }: NearestFilter): boolean => at >= from && at < to;
const passes = (metadata: Metadata, filter: NearestFilter): boolean =>
  (filter.board ?? metadata.board) === metadata.board && (filter.threadID ?? metadata.thread) === metadata.thread && (filter.trip ?? metadata.trip) === metadata.trip && within(metadata.at, filter);

export const fakeSemanticIndex = () => {
  const vectors = new Map<string, PostVector>();
  const index: SemanticIndex = {
    embed: (texts) => okAsync(texts.map(topicVector)),
    upsert: (added) => {
      for (const vector of added) vectors.set(vector.id, vector);
      return okAsync(undefined);
    },
    remove: (ids) => {
      for (const id of ids) vectors.delete(id);
      return okAsync(undefined);
    },
    nearest: (values, filter) =>
      okAsync(
        [...vectors.values()]
          .filter(({ metadata }) => passes(metadata, filter))
          .map((vector): VectorMatch => ({ id: vector.id, similarity: cosine(values, vector.values) }))
          .toSorted((a, b) => b.similarity - a.similarity)
          .slice(0, 100),
      ),
  };
  return { index, stored: () => [...vectors.values()] };
};
