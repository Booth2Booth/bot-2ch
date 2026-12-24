import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';

import { MAX_LISTED_ISSUES, ValidationError } from '../errors';
import { findUIFences } from './fences';
import { UI_KIND_BY_TYPE } from './ui-kinds';
import { MAX_ROW_VALUES, UI_LIMITS, type UIElement, type UISpec } from './ui-spec';
import { checkUIFences, parseUISpec, type CheckedUIFence } from './validate';

const json = (value: unknown): string => JSON.stringify(value);
const fence = (source: string): string => `\`\`\`ui\n${source}\n\`\`\``;
const fences = (sources: readonly string[]): string => sources.map(fence).join('\n\n');

const stat = (over: Record<string, unknown> = {}) => ({ type: 'Stat', props: { label: 'a', value: 1 }, ...over });
const lineProps = { title: 't', series: [{ name: 's', points: [{ t: '2026-12-20T00:00:00+09:00', v: 1 }] }] };
const TYPES =
  'Line, Bar, Timeline, Stat, Group, Disclosure, Text, Badge, Callout, Table, Progress, Panel, Tabs, Grid, Pie, StackedBar, Scatter, Heatmap, Curve, BoxPlot, Interval, Sequence, Diagram or ER';
const single = (element: Record<string, unknown>, root = 'c') => json({ root, elements: { c: element } });
const group = (children: readonly string[], extra: Record<string, unknown> = {}) =>
  json({
    root: 'g',
    elements: { g: { type: 'Group', props: { direction: 'row' }, children }, ...extra },
  });
const repeated = (count: number) =>
  group(
    Array.from({ length: count }, () => 's'),
    { s: stat() },
  );
const groupOf = (count: number) => {
  const ids = Array.from({ length: count }, (_, i) => `s${i}`);
  return group(ids, Object.fromEntries(ids.map((id) => [id, stat()])));
};
const cycle = () =>
  json({
    root: 'a',
    elements: {
      a: { type: 'Group', props: { direction: 'row' }, children: ['b'] },
      b: { type: 'Group', props: { direction: 'row' }, children: ['a'] },
    },
  });
const withChild = () => json({ root: 'c', elements: { c: stat({ children: ['d'] }), d: stat() } });
const orphan = () => json({ root: 'c', elements: { c: stat(), o: stat() } });

const specsOf = (checked: readonly CheckedUIFence[]): readonly UISpec[] => checked.map(({ spec }) => spec);

const failure = (source: string) => {
  const result = parseUISpec(source);
  return result.isErr() ? result.error : [];
};

describe('parseUISpec', () => {
  it.each(Object.values(UI_KIND_BY_TYPE))('$type の example は通る', ({ example }) => {
    expect(parseUISpec(json(example))).toEqual(ok(example));
  });

  it.each([
    ['JSON でない', '{', ''],
    ['JSON の中身が配列', '[]', ''],
    ['root が無い', json({ elements: {} }), 'root'],
    ['elements が無い', json({ root: 'c' }), 'elements'],
    ['root が elements に無い', json({ root: 'x', elements: { c: stat() } }), 'root'],
    ['root が空文字', json({ root: '', elements: { c: stat() } }), 'root'],
    ['elements が空', json({ root: 'x', elements: {} }), 'root'],
    ['知らない type', single({ type: 'Nope', props: {} }), 'elements.c.type'],
    ['prototype にある名前の type', single({ type: 'constructor', props: {} }), 'elements.c.type'],
    ['props が schema に合わない', single(stat({ props: { label: '', value: 1 } })), 'elements.c.props.label'],
    ['props が object でない', single(stat({ props: 1 })), 'elements.c.props'],
    ['配列の中の props', single({ type: 'Line', props: { ...lineProps, series: [{ name: 's', points: [] }] } }), 'elements.c.props.series.0.points'],
    ['存在しない子', group(['nope']), 'elements.g.children'],
    ['子を持てない部品に子', withChild(), 'elements.c.children'],
    ['空の Group', group([]), 'elements.g.children'],
    ['Group の子が無い', json({ root: 'g', elements: { g: { type: 'Group', props: { direction: 'row' } } } }), 'elements.g.children'],
    ['子 21 個の Group', repeated(21), 'elements.g.children'],
    ['循環', cycle(), 'elements'],
    ['自分を子にする Group', json({ root: 'g', elements: { g: { type: 'Group', props: { direction: 'row' }, children: ['g'] } } }), 'elements'],
    ['部品 21 個', json({ root: 'g', elements: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`e${i}`, stat()])) }), 'elements'],
    ['root から辿れない要素', orphan(), 'elements'],
    ['props の中の visible', single(stat({ props: { label: 'a', value: 1, visible: true } })), 'elements.c'],
  ])('%s は止める', (_name, source, path) => {
    expect(failure(source)[0]?.path).toBe(path);
  });

  it('JSON でない入力のメッセージ', () => {
    expect(failure('{')).toEqual([{ path: '', message: 'not valid JSON' }]);
  });

  it('子を持てない部品の空の children は通る', () => {
    expect(parseUISpec(single(stat({ children: [] }))).isOk()).toBe(true);
  });

  it('Group の子 1 個と 20 個は通る', () => {
    expect(parseUISpec(groupOf(1)).isOk()).toBe(true);
    expect(parseUISpec(groupOf(UI_LIMITS.elementsPerSpec - 1)).isOk()).toBe(true);
  });

  it('部品 20 個は通る', () => {
    const elements = Object.fromEntries(Array.from({ length: UI_LIMITS.elementsPerSpec }, (_, i) => [`e${i}`, stat()]));
    const ids = Object.keys(elements).slice(1);
    const root = { type: 'Group', props: { direction: 'row' }, children: ids };
    expect(parseUISpec(json({ root: 'e0', elements: { ...elements, e0: root } })).isOk()).toBe(true);
  });

  const shared = () =>
    json({
      root: 'a',
      elements: {
        a: { type: 'Group', props: { direction: 'row' }, children: ['b', 'c'] },
        b: { type: 'Group', props: { direction: 'row' }, children: ['d'] },
        c: { type: 'Group', props: { direction: 'row' }, children: ['d'] },
        d: stat(),
      },
    });

  it('2 か所の子にされた要素は止める', () => {
    expect(failure(shared())).toEqual([
      { path: 'elements.b.children', message: 'element "d" is referenced more than once' },
      { path: 'elements.c.children', message: 'element "d" is referenced more than once' },
    ]);
  });

  it('同じ id を 1 つの children に 2 回書くと止める', () => {
    const source = json({ root: 'g', elements: { g: { type: 'Group', props: { direction: 'row' }, children: ['s', 's'] }, s: stat() } });
    expect(failure(source)).toEqual([{ path: 'elements.g.children', message: 'element "s" is referenced more than once' }]);
  });

  it('root を子にすると止める', () => {
    expect(failure(cycle())).toEqual([{ path: 'elements', message: 'the root element must not be a child of another element' }]);
  });

  it('root が 2 か所の子でも root の指摘は 1 件', () => {
    const group = { type: 'Group', props: { direction: 'row' } };
    const source = json({ root: 'a', elements: { a: { ...group, children: ['b', 'c'] }, b: { ...group, children: ['a'] }, c: { ...group, children: ['a'] } } });
    expect(failure(source)).toEqual([{ path: 'elements', message: 'the root element must not be a child of another element' }]);
  });

  it('elements が空なら root と elements の両方を指摘する', () => {
    expect(failure(json({ root: 'x', elements: {} })).map((x) => x.path)).toEqual(['root', 'elements']);
  });

  it('props が null なら props の指摘になる', () => {
    expect(failure(single({ type: 'Stat', props: null }))[0]?.path).toBe('elements.c.props');
  });

  it('children がちょうど 19 個なら個数の上限では止めない', () => {
    expect(failure(repeated(UI_LIMITS.childrenPerElement))).toEqual([{ path: 'elements.g.children', message: 'element "s" is referenced more than once' }]);
  });

  it('children が 20 個なら個数の上限で止める', () => {
    expect(failure(repeated(UI_LIMITS.childrenPerElement + 1))).toEqual([{ path: 'elements.g.children', message: 'at most 19 children per element' }]);
  });

  it('子の上限は部品の上限から親の 1 つを引いた数', () => {
    expect(UI_LIMITS.childrenPerElement).toBe(UI_LIMITS.elementsPerSpec - 1);
  });

  it('root から辿れない循環は辿れない要素として止める', () => {
    const source = json({
      root: 'c',
      elements: {
        c: stat(),
        a: { type: 'Group', props: { direction: 'row' }, children: ['b'] },
        b: { type: 'Group', props: { direction: 'row' }, children: ['a'] },
      },
    });
    expect(failure(source).map((x) => x.path)).toEqual(['elements', 'elements']);
  });

  it.each([
    ['子が constructor', json({ root: 'g', elements: { g: { type: 'Group', props: { direction: 'row' }, children: ['constructor'] } } }), 'elements.g.children'],
    ['root が toString', json({ root: 'toString', elements: { c: stat() } }), 'root'],
    ['子が __proto__', json({ root: 'g', elements: { g: { type: 'Group', props: { direction: 'row' }, children: ['__proto__'] } } }), 'elements.g.children'],
  ])('継承された名前は存在しない参照: %s', (_name, source, path) => {
    expect(failure(source)[0]?.path).toBe(path);
  });

  it('own key の constructor は通常の id', () => {
    const source = json({ root: 'constructor', elements: { constructor: stat() } });
    expect(parseUISpec(source).isOk()).toBe(true);
  });

  it.each(['', 'a b', 'あ', 'a'.repeat(65)])('id %j は止める', (id) => {
    const source = `{"root":"c","elements":{"c":${json(stat())},${json(id)}:${json(stat())}}}`;
    expect(failure(source)).toEqual([{ path: 'elements', message: 'element ids must match [A-Za-z0-9_-]{1,64}' }]);
  });

  it('__proto__ という key は zod が落とすので要素にならない', () => {
    const source = `{"root":"c","elements":{"c":${json(stat())},"__proto__":${json(stat())}}}`;
    expect(parseUISpec(source)).toEqual(ok({ root: 'c', elements: { c: stat() } }));
  });

  it('id は 64 文字まで通る', () => {
    const id = 'a'.repeat(64);
    expect(parseUISpec(json({ root: id, elements: { [id]: stat() } })).isOk()).toBe(true);
  });

  it('部品が多すぎるなら他の検査は走らない', () => {
    const elements = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`e${i}`, { type: 'Nope', props: 1, children: ['e0'] }]));
    expect(failure(json({ root: 'e0', elements }))).toEqual([{ path: 'elements', message: 'at most 20 elements per spec' }]);
  });

  it('children が多すぎるなら他の検査は走らない', () => {
    const children = Array.from({ length: 1000 }, () => 'x');
    const source = json({ root: 'g', elements: { g: { type: 'Group', props: { direction: 'row' }, children }, x: { type: 'Nope', props: 1 } } });
    expect(failure(source)).toEqual([{ path: 'elements.g.children', message: 'at most 19 children per element' }]);
  });

  it('props は schema の parse 結果を返す', () => {
    const spec = json({ root: 'c', elements: { c: stat({ props: { label: 'a', value: 1, extra: true } }) } });
    expect(parseUISpec(spec)).toEqual(ok({ root: 'c', elements: { c: stat() } }));
  });

  it('メッセージ: 部品が多すぎる', () => {
    const elements = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`e${i}`, stat()]));
    expect(failure(json({ root: 'e0', elements }))[0]).toEqual({ path: 'elements', message: 'at most 20 elements per spec' });
  });

  it('メッセージ: 循環は 1 件だけ', () => {
    expect(failure(cycle())).toHaveLength(1);
  });

  it('メッセージ: 子を持てない部品', () => {
    expect(failure(withChild())[0]).toEqual({ path: 'elements.c.children', message: 'Stat does not take children' });
  });

  it('メッセージ: Group の子の数', () => {
    expect(failure(group([]))).toEqual([{ path: 'elements.g.children', message: 'Group needs at least 1 child' }]);
    expect(failure(repeated(21))).toEqual([{ path: 'elements.g.children', message: 'at most 19 children per element' }]);
  });

  it('メッセージ: 知らない type', () => {
    expect(failure(single({ type: 'Nope', props: {} }))).toEqual([{ path: 'elements.c.type', message: `unknown type "Nope" (use ${TYPES})` }]);
  });

  it('メッセージ: root が elements に無い', () => {
    expect(failure(json({ root: 'x', elements: { c: stat() } }))[0]?.message).toContain('"x"');
  });

  it('メッセージ: 辿れない要素', () => {
    expect(failure(orphan())).toEqual([{ path: 'elements', message: 'Element "o" is not reachable from root "c".' }]);
  });

  it('複数の誤りは全部返す', () => {
    const source = json({
      root: 'g',
      elements: {
        g: { type: 'Group', props: { direction: 'row' }, children: ['a', 'b'] },
        a: { type: 'Stat', props: { label: '', value: 1 } },
        b: { type: 'Nope', props: {} },
      },
    });
    expect(failure(source).map((issue) => issue.path)).toEqual(['elements.a.props.label', 'elements.b.type']);
  });

  it('props の検査は spec の形が正しいときだけ、type ごとの kind を使う', () => {
    expect(parseUISpec(single({ type: 'Line', props: lineProps })).isOk()).toBe(true);
  });

  it('JSON の余分な項目（visible など）は取り除いて返す', () => {
    const spec = { root: 'c', elements: { c: { ...stat(), visible: false } } };
    expect(parseUISpec(json(spec))).toEqual(ok({ root: 'c', elements: { c: stat() } }));
  });
});

describe('checkUIFences', () => {
  const valid = json(UI_KIND_BY_TYPE.Stat.example);

  it('フェンスが無ければ ok([])', () => {
    expect(checkUIFences('本文だけ')).toEqual(ok([]));
  });

  it('フェンスの spec を順に返す', () => {
    expect(checkUIFences(fences([valid, json(UI_KIND_BY_TYPE.Group.example)])).map(specsOf)).toEqual(ok([UI_KIND_BY_TYPE.Stat.example, UI_KIND_BY_TYPE.Group.example]));
  });

  it('フェンスの位置も一緒に返す', () => {
    const markdown = `前\n${fence(valid)}`;
    expect(checkUIFences(markdown).map((checked) => checked.map(({ block }) => block))).toEqual(ok(findUIFences(markdown)));
  });

  it('フェンス 4 つは通る', () => {
    expect(checkUIFences(fences(Array.from({ length: UI_LIMITS.fencesPerPost }, () => valid))).map(specsOf)).toEqual(ok(Array.from({ length: 4 }, () => UI_KIND_BY_TYPE.Stat.example)));
  });

  it('フェンス 5 つは止める', () => {
    expect(checkUIFences(fences(Array.from({ length: 5 }, () => valid)))).toEqual(err(new ValidationError([{ path: 'body.ui', message: 'at most 4 ui fences per post' }])));
  });

  it('フェンス 5 つは中身が壊れていても数で止める', () => {
    expect(checkUIFences(fences(Array.from({ length: 5 }, () => '{')))).toEqual(err(new ValidationError([{ path: 'body.ui', message: 'at most 4 ui fences per post' }])));
  });

  it('1 MiB の空フェンスは数えきる前に止める', () => {
    const markdown = '```ui\n```\n'.repeat((1024 * 1024) / 10);
    const started = performance.now();
    expect(checkUIFences(markdown)).toEqual(err(new ValidationError([{ path: 'body.ui', message: 'at most 4 ui fences per post' }])));
    expect(performance.now() - started).toBeLessThan(300);
  });

  it('壊れたフェンスの path は body.ui[i] から始まる', () => {
    expect(checkUIFences(fence('{'))).toEqual(err(new ValidationError([{ path: 'body.ui[0]', message: 'not valid JSON' }])));
  });

  it('2 つ目のフェンスの誤りは ui[1]', () => {
    expect(checkUIFences(fences([valid, single({ type: 'Nope', props: {} })]))).toEqual(
      err(new ValidationError([{ path: 'body.ui[1].elements.c.type', message: `unknown type "Nope" (use ${TYPES})` }])),
    );
  });

  it('壊れたフェンスが複数あれば全部の issue を返す', () => {
    const result = checkUIFences(fences(['{', valid, json({ elements: {} })]));
    expect(result.isErr() ? result.error.issues.map((issue) => issue.path) : []).toEqual(['body.ui[0]', 'body.ui[2].root']);
  });

  it('spec の外のフェンス（info string が ui でない）は見ない', () => {
    expect(checkUIFences('```json\n{\n```')).toEqual(ok([]));
  });
});

describe('Disclosure と Text', () => {
  const disclosure = (children: readonly string[], extra: Record<string, unknown> = {}) =>
    json({ root: 'd', elements: { d: { type: 'Disclosure', props: { summary: '今日のログ' }, children }, ...extra } });

  it('Text と Line を持つ Disclosure は通り、root に置ける', () => {
    const source = disclosure(['t', 'c'], { t: { type: 'Text', props: { markdown: '- 9時 起床' } }, c: { type: 'Line', props: lineProps } });
    expect(parseUISpec(source).isOk()).toBe(true);
  });

  it('空の Disclosure は止める', () => {
    expect(
      parseUISpec(disclosure([]))
        ._unsafeUnwrapErr()
        .map((issue) => issue.path),
    ).toEqual(['elements.d.children']);
  });

  it('Text に子は付けられない', () => {
    const source = json({ root: 't', elements: { t: { type: 'Text', props: { markdown: 'a' }, children: ['s'] }, s: stat() } });
    expect(
      parseUISpec(source)
        ._unsafeUnwrapErr()
        .map((issue) => issue.path),
    ).toEqual(['elements.t.children']);
  });

  const texts = (...markdowns: readonly string[]) => {
    const ids = markdowns.map((_, i) => `t${i}`);
    return disclosure(ids, Object.fromEntries(markdowns.map((markdown, i) => [`t${i}`, { type: 'Text', props: { markdown } }])));
  };

  it('Text の markdown は spec 全体で 8000 コードポイントまで', () => {
    expect(UI_LIMITS.textCharsPerSpec).toBe(8000);
    expect(parseUISpec(texts('a'.repeat(4000), 'b'.repeat(4000))).isOk()).toBe(true);
  });

  it('Text の markdown が spec 全体で 8001 コードポイントなら止める', () => {
    expect(failure(texts('a'.repeat(4000), 'b'.repeat(4000), 'c'))).toEqual([{ path: 'elements', message: 'at most 8000 characters of Text markdown per spec' }]);
  });

  it('Text の markdown はコードポイントで数える（絵文字 1 つは 1 文字）', () => {
    expect(parseUISpec(texts('😀'.repeat(2000), 'a'.repeat(4000), 'b'.repeat(2000))).isOk()).toBe(true);
    expect(failure(texts('😀'.repeat(2000), 'a'.repeat(4000), 'b'.repeat(2001)))).toEqual([{ path: 'elements', message: 'at most 8000 characters of Text markdown per spec' }]);
  });

  it('checkUIFences も Disclosure のフェンスを通す', () => {
    expect(checkUIFences(fence(disclosure(['t'], { t: { type: 'Text', props: { markdown: 'a' } } }))).isOk()).toBe(true);
  });
});

describe('Tabs の子の数', () => {
  const tabs = (labels: readonly string[], count: number) => {
    const ids = Array.from({ length: count }, (_, i) => `s${i}`);
    return json({ root: 't', elements: { t: { type: 'Tabs', props: { labels }, children: ids }, ...Object.fromEntries(ids.map((id) => [id, stat()])) } });
  };

  it('labels と同じ数なら通る', () => {
    expect(parseUISpec(tabs(['a', 'b'], 2)).isOk()).toBe(true);
  });

  it.each([
    [['a', 'b'], 1],
    [['a', 'b'], 3],
  ] as const)('labels %j に子 %d 個は children の誤り', (labels, count) => {
    expect(failure(tabs(labels, count))).toEqual([{ path: 'elements.t.children', message: `Tabs needs one child per label (2 labels, ${count} children)` }]);
  });

  it('子が無ければ「1 つ以上」の誤りだけ', () => {
    expect(failure(tabs(['a', 'b'], 0))).toEqual([{ path: 'elements.t.children', message: 'Tabs needs at least 1 child' }]);
  });

  it('labels が壊れていれば props の誤りだけで、数は比べない', () => {
    expect(failure(tabs([], 1)).map(({ path }) => path)).toEqual(['elements.t.props.labels']);
  });
});

describe('Panel・Tabs・Grid の入れ子', () => {
  const nested = (parents: readonly Record<string, unknown>[]) =>
    json({
      root: 'e0',
      elements: { ...Object.fromEntries(parents.map((parent, i) => [`e${i}`, { ...parent, children: [`e${i + 1}`] }])), [`e${parents.length}`]: stat() },
    });
  const panel = { type: 'Panel', props: { title: 'p' } };
  const grid = { type: 'Grid', props: { columns: 2 } };
  const row = { type: 'Group', props: { direction: 'row' } };
  const disclosure = { type: 'Disclosure', props: { summary: 's' } };
  const tooDeep = (path: string) => [{ path, message: 'Panel, Tabs and Grid nest at most 3 deep' }];

  it('3 段は通る', () => {
    expect(parseUISpec(nested([panel, grid, panel])).isOk()).toBe(true);
  });

  it('4 段目を指して止める', () => {
    expect(failure(nested([panel, grid, panel, panel]))).toEqual(tooDeep('elements.e3'));
  });

  it('5 段でも指摘は 4 段目の 1 件', () => {
    expect(failure(nested([panel, grid, panel, panel, panel]))).toEqual(tooDeep('elements.e3'));
  });

  it('Group と Disclosure は間に挟まっても数えない', () => {
    expect(parseUISpec(nested([panel, row, grid, disclosure, panel, row])).isOk()).toBe(true);
    expect(failure(nested([panel, row, grid, disclosure, panel, row, grid]))).toEqual(tooDeep('elements.e6'));
  });

  it('Group と Disclosure だけなら、前から書けた深さのまま通る', () => {
    expect(parseUISpec(nested(Array.from({ length: 19 }, (_, i) => (i % 2 === 0 ? row : disclosure)))).isOk()).toBe(true);
  });

  it('循環していれば深さは数えず、木の誤りだけを返す', () => {
    const source = json({ root: 'a', elements: { a: { ...panel, children: ['b'] }, b: { ...panel, children: ['a'] } } });
    expect(failure(source)).toEqual([{ path: 'elements', message: 'the root element must not be a child of another element' }]);
  });
});

describe('drawn values per post', () => {
  const LIMIT = UI_LIMITS.drawnValuesPerPost;
  const label = (index: number): string => `${index}`;
  const numbers = (count: number): readonly number[] => Array.from({ length: count }, (_, index) => index);
  const table = (rows: number, columns: number): UIElement => ({
    type: 'Table',
    props: { title: 't', columns: numbers(columns).map((i) => ({ label: label(i) })), rows: numbers(rows).map(() => numbers(columns)) },
  });
  const stacked = (bars: number, series: number): UIElement => ({
    type: 'StackedBar',
    props: { title: 't', series: numbers(series).map(label), bars: numbers(bars).map((i) => ({ label: label(i), values: numbers(series) })) },
  });
  const scatter = (series: number, points: number): UIElement => ({
    type: 'Scatter',
    props: { title: 't', x: { label: 'x' }, y: { label: 'y' }, series: numbers(series).map((i) => ({ name: label(i), points: numbers(points).map((n) => ({ x: n, y: n })) })) },
  });
  const heatmap = (rows: number, columns: number): UIElement => ({
    type: 'Heatmap',
    props: { title: 't', columns: numbers(columns).map(label), rows: numbers(rows).map((i) => ({ label: label(i), values: numbers(columns) })) },
  });
  const curve = (series: number, points: number): UIElement => ({
    type: 'Curve',
    props: { title: 't', x: { label: 'x' }, y: { label: 'y' }, series: numbers(series).map((i) => ({ name: label(i), points: numbers(points).map((n) => ({ x: n, y: n })) })) },
  });
  const boxPlot = (boxes: number, outliers: number): UIElement => ({
    type: 'BoxPlot',
    props: { title: 't', boxes: numbers(boxes).map((i) => ({ label: label(i), min: 0, q1: 0, median: 0, q3: 0, max: 0, outliers: numbers(outliers).map((n) => n + 1) })) },
  });
  const interval = (rows: number): UIElement => ({
    type: 'Interval',
    props: { title: 't', rows: numbers(rows).map((i) => ({ label: label(i), value: i, low: i, high: i })) },
  });
  const sequence = (participants: number, steps: number): UIElement => ({
    type: 'Sequence',
    props: { title: 't', participants: numbers(participants).map((i) => ({ id: label(i), label: label(i) })), steps: numbers(steps).map(() => ({ kind: 'note', over: [label(0)], text: 'n' })) },
  });
  const bar: UIElement = { type: 'Bar', props: { title: 't', bars: numbers(50).map((i) => ({ label: label(i), value: i })) } };
  const fenceOf = (elements: readonly UIElement[]): string => {
    const ids = elements.map((_, index) => `e${index}`);
    const spec = { root: 'root', elements: { root: { type: 'Group', props: { direction: 'column' }, children: ids }, ...Object.fromEntries(elements.map((element, index) => [ids[index], element])) } };
    return `\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``;
  };
  const times = (count: number, element: UIElement): readonly UIElement[] => numbers(count).map(() => element);
  const issuesOf = (fences: readonly (readonly UIElement[])[]) =>
    checkUIFences(fences.map(fenceOf).join('\n\n')).match(
      () => [],
      (error) => error.issues,
    );

  it.each([
    ['Table cells', table(100, 10), 1000],
    ['StackedBar values', stacked(50, 8), 400],
    ['Scatter points', scatter(2, 500), 1000],
    ['Heatmap cells', heatmap(20, 25), 500],
    ['Curve points', curve(2, 500), 1000],
    ['BoxPlot numbers and outliers', boxPlot(50, 5), 500],
    ['Sequence participants and steps', sequence(8, 42), 500],
  ])('takes %s up to the limit over all fences, and refuses one element more', (_name, element, size) => {
    const full = times(LIMIT / size, element);
    const [first, second] = [full.slice(0, full.length / 2), full.slice(full.length / 2)];
    expect(issuesOf([first, second])).toEqual([]);
    expect(issuesOf([first, [...second, element]])).toEqual([
      {
        path: 'body.ui',
        message: `Table, StackedBar, Scatter, Heatmap, Curve, BoxPlot, Interval, Sequence, Diagram and ER draw at most ${LIMIT} values per post together, but this post has ${LIMIT + size}`,
      },
    ]);
  });

  it('takes three diagrams at every limit in a post, and refuses a fourth', () => {
    const full: UIElement = {
      type: 'Diagram',
      props: {
        title: 't',
        nodes: numbers(40).map((i) => (i < 8 ? { id: `n${i}`, label: label(i), group: `g${i}` } : { id: `n${i}`, label: label(i) })),
        groups: numbers(8).map((i) => ({ id: `g${i}`, label: label(i) })),
        edges: numbers(60).map(() => ({ from: 'n0', to: 'n1' })),
      },
    };
    expect(issuesOf([times(3, full)])).toEqual([]);
    expect(issuesOf([times(3, full), [full]])).toEqual([
      { path: 'body.ui', message: `Table, StackedBar, Scatter, Heatmap, Curve, BoxPlot, Interval, Sequence, Diagram and ER draw at most ${LIMIT} values per post together, but this post has 4320` },
    ]);
  });

  it('takes a BoxPlot without outliers as 5 values per box', () => {
    const plain: UIElement = { type: 'BoxPlot', props: { title: 't', boxes: [{ label: 'a', min: 0, q1: 0, median: 0, q3: 0, max: 0 }] } };
    const full = [table(100, 10), table(100, 10), table(100, 10), table(99, 10), table(1, 5)];
    expect(issuesOf([[...full, plain]])).toEqual([]);
    expect(issuesOf([[...full, table(1, 1), plain]])).toHaveLength(1);
  });

  // An Interval row counts 3, which does not divide the limit, so Scatter points fill the rest.
  it('takes 3 values per Interval row up to the limit, and refuses one row more', () => {
    const full = times(26, interval(50));
    const [first, second] = [full.slice(0, 13), [...full.slice(13), scatter(1, 100)]];
    expect(issuesOf([first, second])).toEqual([]);
    expect(issuesOf([first, [...second, interval(1)]])).toEqual([
      {
        path: 'body.ui',
        message: `Table, StackedBar, Scatter, Heatmap, Curve, BoxPlot, Interval, Sequence, Diagram and ER draw at most ${LIMIT} values per post together, but this post has ${LIMIT + 3}`,
      },
    ]);
  });

  it('adds up different kinds', () => {
    expect(issuesOf([[table(100, 10), table(100, 10), scatter(2, 500), heatmap(20, 25), heatmap(20, 25)]])).toEqual([]);
    expect(issuesOf([[table(100, 10), table(100, 10), scatter(2, 500), heatmap(20, 25), heatmap(20, 25), table(1, 1)]])).toHaveLength(1);
  });

  it('counts none of the kinds that came before it, so every stored post stays valid', () => {
    expect(issuesOf(times(4, bar).map(() => times(19, bar)))).toEqual([]);
  });

  it('reports a broken fence before the sum', () => {
    const markdown = `${fenceOf(times(19, table(100, 10)))}\n\n\`\`\`ui\n{\n\`\`\``;
    expect(checkUIFences(markdown)._unsafeUnwrapErr().issues).toEqual([{ path: 'body.ui[1]', message: 'not valid JSON' }]);
  });
});

describe('a spec of very many wrong values', () => {
  const HUGE = 300_000;
  const wrong = (count: number) => Array.from({ length: count }, () => ({}));
  const tooLong = (path: string) => [{ path: `elements.c.props.${path}`, message: `Too big: expected array to have <=${MAX_ROW_VALUES} items` }];

  it.each([
    ['Table', { title: 't', columns: [{ label: 'a' }], rows: [wrong(HUGE)] }, 'rows.0'],
    ['StackedBar', { title: 't', series: ['a'], bars: [{ label: 'a', values: wrong(HUGE) }] }, 'bars.0.values'],
    ['Heatmap', { title: 't', columns: ['a'], rows: [{ label: 'a', values: wrong(HUGE) }] }, 'rows.0.values'],
  ])('counts the values of a %s row before it reads them', (type, props, path) => {
    expect(failure(single({ type, props }))).toEqual(tooLong(path));
  });

  it('counts the children and the elements before it reads them', () => {
    expect(failure(single({ type: 'Group', props: { direction: 'row' }, children: wrong(HUGE) }))).toEqual([{ path: 'elements.c.children', message: 'at most 19 children per element' }]);
    const elements = Object.fromEntries(Array.from({ length: 1000 }, (_, i) => [`e${i}`, 0]));
    expect(failure(json({ root: 'e0', elements }))).toEqual([{ path: 'elements', message: 'at most 20 elements per spec' }]);
  });

  it.each([
    ['an array', []],
    ['a long array', Array.from({ length: 30 }, () => 0)],
    ['null', null],
    ['a number', 5],
    ['a long string', 'x'.repeat(30)],
  ])('leaves elements that are %s to the shape check', (_name, elements) => {
    expect(failure(json({ root: 'c', elements }))).toEqual([{ path: 'elements', message: expect.stringMatching(/expected record/) }]);
  });

  it.each([
    ['an element that is null', { c: null }, 'elements.c'],
    ['an element that is a number', { c: 5 }, 'elements.c'],
    ['children that are no array', { c: stat({ children: 'x'.repeat(30) }) }, 'elements.c.children'],
  ])('leaves %s to the shape check', (_name, elements, path) => {
    expect(failure(json({ root: 'c', elements })).map((issue) => issue.path)).toEqual([path]);
  });

  it.each([
    ['Table', (count: number) => ({ title: 't', columns: [{ label: 'a' }], rows: [Array.from({ length: count }, () => 1)] }), 'cells, but the table has 1 columns'],
    ['StackedBar', (count: number) => ({ title: 't', series: ['a'], bars: [{ label: 'a', values: Array.from({ length: count }, () => 1) }] }), 'values, but there are 1 series'],
    ['Heatmap', (count: number) => ({ title: 't', columns: ['a'], rows: [{ label: 'a', values: Array.from({ length: count }, () => 1) }] }), 'values, but there are 1 columns'],
  ])('still says how a %s row of up to MAX_ROW_VALUES values differs', (type, propsOf, message) => {
    expect(MAX_ROW_VALUES).toBe(50);
    expect(failure(single({ type, props: propsOf(MAX_ROW_VALUES) })).map((issue) => issue.message)).toEqual([`has 50 ${message}`]);
  });

  const badStats = (from: number, count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`s${from + i}`, { type: 'Bar', props: { title: 't', bars: wrong(10) } }]));
  const statGroup = (count: number) => group(Object.keys(badStats(0, count)), badStats(0, count));

  it('reads no further element once the issues fill an answer', () => {
    // 20 issues per element: the third one passes 50.
    const paths = failure(statGroup(5)).map((issue) => issue.path.split('.')[1]);
    expect([...new Set(paths)]).toEqual(['s0', 's1', 's2']);
    expect(failure(statGroup(2))).toHaveLength(40);
  });

  it('reads the elements that follow while the issues are fewer than an answer lists', () => {
    const one = { type: 'Bar', props: { title: 't', bars: wrong((MAX_LISTED_ISSUES - 2) / 2) } };
    const elements = { a: one, b: { type: 'Bar', props: { title: '', bars: [{ label: 'a', value: 1 }] } }, c: stat({ props: { label: '', value: 1 } }), d: stat({ props: { label: '', value: 1 } }) };
    expect(failure(group(['a', 'b', 'c', 'd'], elements)).map((issue) => issue.path.split('.')[1])).toEqual([...Array.from({ length: 48 }, () => 'a'), 'b', 'c']);
  });

  it('reads no further fence once the issues fill an answer', () => {
    const result = checkUIFences(fences([statGroup(3), '{']));
    const issues = result.isErr() ? result.error.issues : [];
    expect(issues).toHaveLength(MAX_LISTED_ISSUES + 1);
    expect(issues.at(-1)?.path).toBe('(more)');
    expect(checkUIFences(fences([statGroup(2), '{']))).toMatchObject({ error: { issues: expect.arrayContaining([{ path: 'body.ui[1]', message: 'not valid JSON' }]) } });
  });
});
