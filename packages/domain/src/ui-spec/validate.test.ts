import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';

import { ValidationError } from '../errors';
import { UI_KIND_BY_TYPE } from './ui-kinds';
import { UI_LIMITS } from './ui-spec';
import { checkUIFences, parseUISpec } from './validate';

const json = (value: unknown): string => JSON.stringify(value);
const fence = (source: string): string => `\`\`\`ui\n${source}\n\`\`\``;
const fences = (sources: readonly string[]): string => sources.map(fence).join('\n\n');

const stat = (over: Record<string, unknown> = {}) => ({ type: 'Stat', props: { label: 'a', value: 1 }, ...over });
const lineProps = { title: 't', series: [{ name: 's', points: [{ t: '2026-12-20T00:00:00+09:00', v: 1 }] }] };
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
    ['知らない type', single({ type: 'Pie', props: {} }), 'elements.c.type'],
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
    expect(parseUISpec(repeated(UI_LIMITS.elementsPerSpec)).isOk()).toBe(true);
  });

  it('部品 20 個は通る', () => {
    const elements = Object.fromEntries(Array.from({ length: UI_LIMITS.elementsPerSpec }, (_, i) => [`e${i}`, stat()]));
    const ids = Object.keys(elements).slice(1);
    const root = { type: 'Group', props: { direction: 'row' }, children: ids };
    expect(parseUISpec(json({ root: 'e0', elements: { ...elements, e0: root } })).isOk()).toBe(true);
  });

  it('同じ要素を 2 か所の子にしても循環ではない', () => {
    const spec = json({
      root: 'a',
      elements: {
        a: { type: 'Group', props: { direction: 'row' }, children: ['b', 'c'] },
        b: { type: 'Group', props: { direction: 'row' }, children: ['d'] },
        c: { type: 'Group', props: { direction: 'row' }, children: ['d'] },
        d: stat(),
      },
    });
    expect(parseUISpec(spec).isOk()).toBe(true);
  });

  it('メッセージ: 部品が多すぎる', () => {
    const elements = Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`e${i}`, stat()]));
    expect(failure(json({ root: 'e0', elements }))[0]).toEqual({ path: 'elements', message: 'at most 20 elements per spec' });
  });

  it('メッセージ: 循環', () => {
    expect(failure(cycle())).toEqual([{ path: 'elements', message: 'elements must not reference each other in a cycle' }]);
  });

  it('メッセージ: 子を持てない部品', () => {
    expect(failure(withChild())[0]).toEqual({ path: 'elements.c.children', message: 'Stat does not take children' });
  });

  it('メッセージ: Group の子の数', () => {
    expect(failure(group([]))).toEqual([{ path: 'elements.g.children', message: 'Group needs 1 to 20 children' }]);
    expect(failure(repeated(21))).toEqual([{ path: 'elements.g.children', message: 'Group needs 1 to 20 children' }]);
  });

  it('メッセージ: 知らない type', () => {
    expect(failure(single({ type: 'Pie', props: {} }))).toEqual([{ path: 'elements.c.type', message: 'unknown type "Pie" (use Line, Bar, Timeline, Stat or Group)' }]);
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
        b: { type: 'Pie', props: {} },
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
    expect(checkUIFences(fences([valid, json(UI_KIND_BY_TYPE.Group.example)]))).toEqual(ok([UI_KIND_BY_TYPE.Stat.example, UI_KIND_BY_TYPE.Group.example]));
  });

  it('フェンス 4 つは通る', () => {
    expect(checkUIFences(fences(Array.from({ length: UI_LIMITS.fencesPerPost }, () => valid))).isOk()).toBe(true);
  });

  it('フェンス 5 つは止める', () => {
    expect(checkUIFences(fences(Array.from({ length: 5 }, () => valid)))).toEqual(err(new ValidationError([{ path: 'body.ui', message: 'at most 4 ui fences per post' }])));
  });

  it('フェンス 5 つは中身が壊れていても数で止める', () => {
    expect(checkUIFences(fences(Array.from({ length: 5 }, () => '{')))).toEqual(err(new ValidationError([{ path: 'body.ui', message: 'at most 4 ui fences per post' }])));
  });

  it('壊れたフェンスの path は body.ui[i] から始まる', () => {
    expect(checkUIFences(fence('{'))).toEqual(err(new ValidationError([{ path: 'body.ui[0]', message: 'not valid JSON' }])));
  });

  it('2 つ目のフェンスの誤りは ui[1]', () => {
    expect(checkUIFences(fences([valid, single({ type: 'Pie', props: {} })]))).toEqual(
      err(new ValidationError([{ path: 'body.ui[1].elements.c.type', message: 'unknown type "Pie" (use Line, Bar, Timeline, Stat or Group)' }])),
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
