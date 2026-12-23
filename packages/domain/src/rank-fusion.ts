// Search hits of several rankings as one (reciprocal rank fusion), and the scores a reader sees.

/** A post of a ranked list: its write order and its score, a whole number from 0 to MAX_SCORE. */
export type Ranked = { readonly seq: number; readonly score: number };

export const MAX_SCORE = 1000;
/** The usual constant of reciprocal rank fusion: it keeps the first places of one list from winning alone. */
const RRF_K = 60;

/** Cosine similarity as a score; opposite directions are as unrelated as orthogonal ones. */
export const similarityScore = (cosine: number): number => Math.round(Math.min(1, Math.max(0, cosine)) * MAX_SCORE);

/** Best first; the newer post on a tie. The score is the share of what first place in every list would give. */
export const fuseRanks = (lists: readonly (readonly number[])[], limit: number): readonly Ranked[] => {
  const sums = lists
    .flatMap((seqs) => seqs.map((seq, index) => ({ seq, part: (RRF_K + 1) / (RRF_K + 1 + index) })))
    .reduce((acc, { seq, part }) => acc.set(seq, (acc.get(seq) ?? 0) + part), new Map<number, number>());
  return [...sums]
    .toSorted(([seqA, sumA], [seqB, sumB]) => sumB - sumA || seqB - seqA)
    .slice(0, limit)
    .map(([seq, sum]) => ({ seq, score: Math.round((sum / lists.length) * MAX_SCORE) }));
};
