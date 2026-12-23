import { describe, expect, it } from 'vitest';
import { cosine, EVAL_DIMENSIONS, EVAL_MODEL, EVAL_POSTS, EVAL_QUERIES, evalTexts, evaluate, reportOf, vectorsIn } from './semantic-eval';

const unit = (axis: number): readonly number[] => Array.from({ length: EVAL_DIMENSIONS }, (_, index) => (index === axis ? 1 : 0));
const POSTS = Object.keys(EVAL_POSTS);

describe('the evaluation set', () => {
  it('asks the model of the deployment', () => {
    expect(EVAL_MODEL).toBe('@cf/baai/bge-m3');
  });

  it('has a post on each topic, three of them asked for', () => {
    const words = { glitch: 'データモッシュ', proposal: '再提案', quiet: '静音時間', lunch: 'カレー', camera: 'カメラ', deploy: 'デプロイ', meeting: '打ち合わせ', alarm: 'アラーム' };
    expect(Object.entries(EVAL_POSTS).map(([post, text]) => [post, text.includes(words[post as keyof typeof words])])).toEqual(Object.keys(words).map((post) => [post, true]));
  });

  it('asks for posts that share no word of three characters with the query', () => {
    for (const { query, wanted } of EVAL_QUERIES) {
      const trigrams = Array.from({ length: query.length - 2 }, (_, index) => query.slice(index, index + 3));
      expect(trigrams.filter((part) => EVAL_POSTS[wanted].includes(part))).toEqual([]);
    }
  });

  it('sends the posts first, then the queries', () => {
    expect(evalTexts()).toEqual([...Object.values(EVAL_POSTS), '映像が壊れていく表現', '断られた提案をもう一度出す条件', '夜中に声を出してはいけない時間帯']);
  });
});

describe('vectorsIn', () => {
  it('refuses every vector when one is short', () => {
    expect(vectorsIn({ result: { data: [unit(0), [1]] } }, 2)).toBeUndefined();
  });

  it('reads one vector of 1024 numbers per text', () => {
    expect(vectorsIn({ result: { data: [unit(0), unit(1)] }, success: true }, 2)).toEqual([unit(0), unit(1)]);
  });

  it.each([
    null,
    'x',
    {},
    { result: null },
    { result: 'x' },
    { result: {} },
    { result: { data: 'x' } },
    { result: { data: [] } },
    { result: { data: [[1]] } },
    { result: { data: ['x'.repeat(1024)] } },
    { result: { data: [[...unit(0).slice(1), null]] } },
  ])('refuses %j', (answer) => {
    expect(vectorsIn(answer, 1)).toBeUndefined();
  });
});

it('cosine does not depend on the length of the vectors', () => {
  expect(cosine([1, 0], [5, 0])).toBe(1);
  expect(cosine([1, 0], [0, 2])).toBe(0);
  expect(cosine([3, 4], [4, 3])).toBeCloseTo(0.96);
});

describe('evaluate', () => {
  const posts = POSTS.map((_, index) => unit(index));

  it('ranks the wanted post first when it is the nearest', () => {
    const rows = evaluate([...posts, ...EVAL_QUERIES.map(({ wanted }) => unit(POSTS.indexOf(wanted)))]);

    expect(rows.map(({ rank }) => rank)).toEqual([1, 1, 1]);
    expect(rows[0]?.top).toEqual([
      { post: 'glitch', similarity: 1 },
      { post: 'proposal', similarity: 0 },
      { post: 'quiet', similarity: 0 },
    ]);
  });

  it('says at which rank a wanted post came that is not', () => {
    const lunch = unit(POSTS.indexOf('lunch'));
    const rows = evaluate([...posts, lunch, lunch, lunch]);

    expect(rows.map(({ rank }) => rank)).toEqual([2, 3, 4]);
    expect(reportOf(rows).split('\n')[0]).toBe('MISS 映像が壊れていく表現 -> glitch is number 2 (lunch 1.000, glitch 0.000, proposal 0.000)');
    expect(reportOf(evaluate([...posts, unit(0), lunch, lunch])).split('\n')[0]).toBe('ok   映像が壊れていく表現 -> glitch is number 1 (glitch 1.000, proposal 0.000, quiet 0.000)');
  });
});
