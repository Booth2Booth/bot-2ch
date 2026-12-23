// Does the real model find a post by a description that shares no word with it? The posts are made up; the unit tests
// of the search itself use a fake embedder (apps/web/src/server/services/embedding.fixture.ts).

export const EVAL_MODEL = '@cf/baai/bge-m3';
export const EVAL_DIMENSIONS = 1024;

export const EVAL_POSTS = {
  glitch: 'データモッシュは P フレームだけを残して前の絵を引きずらせる。グリッチの作り方としては一番手軽',
  proposal: '却下された案は、前提が変わったときだけ再提案してよい。同じ理由のまま出し直さない',
  quiet: '静音時間は 23 時から 7 時まで。その間は読み上げを止めて、通知は画面だけにする',
  lunch: '今日の昼はカレーにした。辛さは中辛で、福神漬けを多めに乗せた',
  camera: '会場のカメラは 1080p の 60fps で入力し、スイッチャーの手前で色を合わせておく',
  deploy: 'デプロイの前に、未適用の migration が無いかを必ず確かめる',
  meeting: '来週の打ち合わせは水曜の 15 時から。議題は前日までに書いておく',
  alarm: '朝のアラームは 7 時半に鳴らし、カーテンも一緒に開ける',
} as const;

export type EvalPost = keyof typeof EVAL_POSTS;

export const EVAL_QUERIES: readonly { readonly query: string; readonly wanted: EvalPost }[] = [
  { query: '映像が壊れていく表現', wanted: 'glitch' },
  { query: '断られた提案をもう一度出す条件', wanted: 'proposal' },
  { query: '夜中に声を出してはいけない時間帯', wanted: 'quiet' },
];

type Vector = readonly number[];
export type EvalRow = { readonly query: string; readonly wanted: EvalPost; readonly rank: number; readonly top: readonly { readonly post: string; readonly similarity: number }[] };

const isVector = (value: unknown): value is Vector => Array.isArray(value) && value.length === EVAL_DIMENSIONS && value.every((item) => Number.isFinite(item));

/** The vectors in an answer of the Workers AI REST API, or undefined when it is not one vector of 1024 numbers per text. */
export const vectorsIn = (answer: unknown, texts: number): readonly Vector[] | undefined => {
  if (typeof answer !== 'object' || answer === null || !('result' in answer)) return undefined;
  const { result } = answer;
  if (typeof result !== 'object' || result === null || !('data' in result)) return undefined;
  const { data } = result;
  return Array.isArray(data) && data.length === texts && data.every(isVector) ? data : undefined;
};

const dot = (a: Vector, b: Vector): number => a.reduce((sum, value, index) => sum + value * (b[index] ?? 0), 0);
export const cosine = (a: Vector, b: Vector): number => dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));

/** The posts and then the queries, as one call of the model takes them. */
export const evalTexts = (): readonly string[] => [...Object.values(EVAL_POSTS), ...EVAL_QUERIES.map(({ query }) => query)];

/** `vectors` in the order of evalTexts. `rank` is 1 when the wanted post is the nearest. */
export const evaluate = (vectors: readonly Vector[]): readonly EvalRow[] => {
  const posts = Object.keys(EVAL_POSTS);
  return EVAL_QUERIES.map(({ query, wanted }, index) => {
    const asked = vectors[posts.length + index] ?? [];
    const ranked = posts.map((post, at) => ({ post, similarity: cosine(asked, vectors[at] ?? []) })).toSorted((a, b) => b.similarity - a.similarity);
    return { query, wanted, rank: ranked.findIndex(({ post }) => post === wanted) + 1, top: ranked.slice(0, 3) };
  });
};

export const reportOf = (rows: readonly EvalRow[]): string =>
  rows
    .map(
      ({ query, wanted, rank, top }) => `${rank === 1 ? 'ok  ' : 'MISS'} ${query} -> ${wanted} is number ${rank} (${top.map(({ post, similarity }) => `${post} ${similarity.toFixed(3)}`).join(', ')})`,
    )
    .join('\n');
