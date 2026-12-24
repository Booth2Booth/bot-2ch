import { describe, expect, it } from 'vitest';
import type { z } from 'zod';

import type { UIKind } from './define-ui-kind';
import { barKind } from './kinds/bar';
import { disclosureKind } from './kinds/disclosure';
import { groupKind } from './kinds/group';
import { lineKind } from './kinds/line';
import { statKind } from './kinds/stat';
import { textKind } from './kinds/text';
import { timelineKind } from './kinds/timeline';
import { UI_KIND_BY_TYPE, type UIType } from './ui-kinds';
import { UI_LIMITS, uiSpecShapeSchema, type UISpec } from './ui-spec';

const KINDS: Readonly<Record<string, UIKind<string, z.ZodType>>> = UI_KIND_BY_TYPE;

const summarizeElement = (spec: UISpec, id: string): string => {
  const element = spec.elements[id];
  const kind = element === undefined ? undefined : KINDS[element.type];
  if (element === undefined || kind === undefined) return '';
  const children = (element.children ?? []).map((child) => summarizeElement(spec, child));
  return kind.summarize(kind.props.parse(element.props), children);
};

const EXAMPLE_SUMMARY: Readonly<Record<UIType, string>> = {
  Line: 'Line「室温」1 系列 / 3 点, 2026-12-20T00:00:00+09:00/2026-12-20T00:10:00+09:00',
  Bar: 'Bar「勢い」2 本, 最大 雑談 312',
  Timeline: 'Timeline「在宅」1 レーン / 2 区間, 2026-12-20T09:00:00+09:00/2026-12-20T18:00:00+09:00',
  Stat: 'Stat 今日のレス: 312件 (+40)',
  Group: 'Stat 今日のレス: 312件; Stat 今週のレス: 1840件',
  Disclosure: '▸ 今日のログ: 9時に起床。 12時に昼食。; Stat 今日のレス: 312件',
  Text: '9時に起床。 12時に昼食。',
  Badge: 'Badge 稼働中 (ok)',
  Callout: 'Callout 注意「メンテナンス」: 22時から30分止まります。',
  Table: 'Table「当番」3 列 / 2 行: 曜日, 担当, 件数',
  Progress: 'Progress 移行: 312/400件 (78%)',
  Panel: 'Panel「サーバー」: Badge 稼働中 (ok); Stat CPU: 41%',
  Tabs: 'Tabs 今日: Stat レス: 312件; 今週: Stat レス: 1840件',
  Grid: 'Stat 今日のレス: 312件; Stat 今週のレス: 1840件',
  Pie: 'Pie「板の割合」3 切れ, 最大 雑談 312 (62%)',
  StackedBar: 'StackedBar「板別の投稿」2 本 / 2 系列, 最大 雑談 合計 312',
  Scatter: 'Scatter「気温と売上」1 系列 / 3 点, 気温 × 売上',
  Heatmap: 'Heatmap「時間帯」2 行 / 3 列, 0〜42',
  Curve: 'Curve「学習曲線」2 系列 / 6 点, 学習データ × 正解率',
  BoxPlot: 'BoxPlot「追加した行数」2 箱, 中央値の最大 feat 320',
  Interval: 'Interval「効果の大きさ」3 区間, 最大 B 1.6 [1.1, 2.3]',
  Sequence: 'Sequence「投稿」3 者, 5 手順: bot → Worker: post; Worker → Worker: 本文を検証; Worker → D1: insert; Worker → bot: 201',
  Diagram: 'Diagram「構成」3 ノード, 2 線: bot →(MCP) Worker; Worker → D1',
  ER: 'ER「板」2 テーブル, 1 関係: threads 1—0..* posts',
};

const time = (minutes: number): string => {
  const h = String(Math.floor(minutes / 60)).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return `2026-12-20T${h}:${m}:00+09:00`;
};
const points = (count: number) => Array.from({ length: count }, (_, i) => ({ t: time((i * 5) % 1440), v: i }));
const series = (name: string, count: number) => ({ name, points: points(count) });
const line = (over: { series?: number; points?: number; t?: string; v?: number }) => {
  const base = Array.from({ length: over.series ?? 1 }, (_, i) => series(`s${i}`, over.points ?? 2));
  const first = base[0];
  const edited = first
    ? [
        {
          ...first,
          points: first.points.map((p, i) => (i === 0 ? { t: over.t ?? p.t, v: over.v ?? p.v } : p)),
        },
        ...base.slice(1),
      ]
    : base;
  return { schema: lineKind.props, value: { title: 't', series: edited } };
};
const bar = (count: number) => ({
  schema: barKind.props,
  value: { title: 't', bars: Array.from({ length: count }, (_, i) => ({ label: `l${i}`, value: i })) },
});
const timeline = (span: { start: string; end: string }) => ({
  schema: timelineKind.props,
  value: { title: 't', lanes: [{ name: 'n', spans: [span] }] },
});

const lanes = (laneCount: number, spanCount: number) => ({
  schema: timelineKind.props,
  value: {
    title: 't',
    lanes: Array.from({ length: laneCount }, (_, i) => ({
      name: `n${i}`,
      spans: Array.from({ length: spanCount }, () => ({ start: '2026-12-20T09:00:00+09:00', end: '2026-12-20T10:00:00+09:00' })),
    })),
  },
});

describe('UI_LIMITS', () => {
  it('has the values the design fixes', () => {
    expect(UI_LIMITS).toEqual({
      fencesPerPost: 4,
      elementsPerSpec: 20,
      childrenPerElement: 19,
      seriesPerChart: 8,
      pointsPerSeries: 500,
      barsPerChart: 50,
      textCharsPerSpec: 8000,
      lanesPerChart: 8,
      spansPerLane: 500,
      columnsPerTable: 10,
      rowsPerTable: 100,
      tabsPerElement: 8,
      layoutDepth: 3,
      slicesPerChart: 8,
      columnsPerHeatmap: 31,
      rowsPerHeatmap: 24,
      outliersPerBox: 50,
      participantsPerSequence: 8,
      stepsPerSequence: 50,
      nodesPerDiagram: 40,
      edgesPerDiagram: 60,
      groupsPerDiagram: 8,
      groupDepth: 3,
      entitiesPerER: 20,
      columnsPerEntity: 20,
      relationsPerER: 30,
      drawnValuesPerPost: 4000,
    });
  });
});

describe('UI_KIND_BY_TYPE', () => {
  it('is keyed by the kind types and nothing else', () => {
    expect(Object.keys(UI_KIND_BY_TYPE)).toEqual([
      'Line',
      'Bar',
      'Timeline',
      'Stat',
      'Group',
      'Disclosure',
      'Text',
      'Badge',
      'Callout',
      'Table',
      'Progress',
      'Panel',
      'Tabs',
      'Grid',
      'Pie',
      'StackedBar',
      'Scatter',
      'Heatmap',
      'Curve',
      'BoxPlot',
      'Interval',
      'Sequence',
      'Diagram',
      'ER',
    ]);
    for (const [key, kind] of Object.entries(UI_KIND_BY_TYPE)) expect(kind.type).toBe(key);
  });
});

describe.each(Object.values(UI_KIND_BY_TYPE))('$type', (kind) => {
  it('example の root がこの kind で、props が schema を通る', () => {
    const root = kind.example.elements[kind.example.root];
    expect(root?.type).toBe(kind.type);
    expect(kind.props.safeParse(root?.props).success).toBe(true);
  });

  it('example の要約は空でない', () => {
    expect(summarizeElement(kind.example, kind.example.root)).not.toBe('');
  });

  it('example の要素はどれも既知の kind で、props が schema を通る', () => {
    for (const element of Object.values(kind.example.elements)) {
      const known = KINDS[element.type];
      expect(known?.props.safeParse(element.props).success).toBe(true);
    }
  });

  it('example の要約', () => {
    expect(summarizeElement(kind.example, kind.example.root)).toBe(EXAMPLE_SUMMARY[kind.type]);
  });

  it('example は spec の形を通る', () => {
    expect(uiSpecShapeSchema.safeParse(kind.example).success).toBe(true);
  });

  it('example は elementsPerSpec 以内で、子は存在する要素を指す', () => {
    const ids = Object.keys(kind.example.elements);
    expect(ids.length).toBeLessThanOrEqual(UI_LIMITS.elementsPerSpec);
    for (const element of Object.values(kind.example.elements)) for (const child of element.children ?? []) expect(ids).toContain(child);
  });

  it('description は英語の説明で、空でない', () => {
    expect(kind.description).toMatch(/^[A-Z].+\.$/);
  });

  it('子を持てるのは入れ物の kind だけ', () => {
    expect(kind.acceptsChildren).toBe(['Group', 'Disclosure', 'Panel', 'Tabs', 'Grid'].includes(kind.type));
  });

  it('入れ子の深さを数えるのは Panel・Tabs・Grid だけ（前からある kind は数えない）', () => {
    expect(kind.countsAsLayout ?? false).toBe(['Panel', 'Tabs', 'Grid'].includes(kind.type));
  });
});

describe('summaries', () => {
  it('Line の要約', () => {
    expect(lineKind.summarize({ title: '室温', unit: '℃', series: [series('居間', 288), series('寝室', 288)] }, [])).toBe(
      'Line「室温」2 系列 / 576 点, 2026-12-20T00:00:00+09:00/2026-12-20T23:55:00+09:00',
    );
  });

  it('Bar の要約', () => {
    expect(
      barKind.summarize(
        {
          title: '勢い',
          bars: [
            { label: '雑談', value: 312 },
            { label: 'ニュース', value: 140 },
          ],
        },
        [],
      ),
    ).toBe('Bar「勢い」2 本, 最大 雑談 312');
  });

  it('Line と Bar の example は unit を持つ', () => {
    expect(lineKind.example.elements.chart?.props).toMatchObject({ unit: '℃' });
    expect(barKind.example.elements.chart?.props).toMatchObject({ unit: '件' });
  });

  it('Bar の最大は同値なら先の棒', () => {
    expect(
      barKind.summarize(
        {
          title: 't',
          bars: [
            { label: 'a', value: 1 },
            { label: 'b', value: 5 },
            { label: 'c', value: 5 },
          ],
        },
        [],
      ),
    ).toBe('Bar「t」3 本, 最大 b 5');
  });

  it('Bar の最大は負の値だけでも決まる', () => {
    expect(
      barKind.summarize(
        {
          title: 't',
          bars: [
            { label: 'a', value: -5 },
            { label: 'b', value: -1 },
          ],
        },
        [],
      ),
    ).toBe('Bar「t」2 本, 最大 b -1');
  });

  it('Timeline の要約', () => {
    expect(
      timelineKind.summarize(
        {
          title: '在宅',
          lanes: [
            {
              name: '父',
              spans: [
                { start: '2026-12-20T09:00:00+09:00', end: '2026-12-20T12:00:00+09:00', label: '仕事' },
                { start: '2026-12-20T13:00:00+09:00', end: '2026-12-20T18:00:00+09:00' },
              ],
            },
          ],
        },
        [],
      ),
    ).toBe('Timeline「在宅」1 レーン / 2 区間, 2026-12-20T09:00:00+09:00/2026-12-20T18:00:00+09:00');
  });

  it('Stat の要約', () => {
    expect(statKind.summarize({ label: '今日のレス', value: 312, unit: '件', delta: 40 }, [])).toBe('Stat 今日のレス: 312件 (+40)');
  });

  it('Stat は delta と unit が無ければ付けない', () => {
    expect(statKind.summarize({ label: '状態', value: '良好' }, [])).toBe('Stat 状態: 良好');
  });

  it('Stat の delta が負なら符号はそのまま、0 は +0', () => {
    expect(statKind.summarize({ label: 'a', value: 1, delta: -3 }, [])).toBe('Stat a: 1 (-3)');
    expect(statKind.summarize({ label: 'a', value: 1, delta: 0 }, [])).toBe('Stat a: 1 (+0)');
  });

  it('Group の要約は子をつなぐ', () => {
    expect(groupKind.summarize({ direction: 'row' }, ['A', 'B'])).toBe('A; B');
  });
});

describe('markdownOf', () => {
  it('is the markdown of a Text and empty for the other kinds', () => {
    const counted = Object.fromEntries(
      Object.values(KINDS).map((kind) => [
        kind.type,
        Object.values(kind.example.elements)
          .filter((element) => element.type === kind.type)
          .map((element) => kind.markdownOf(element.props)),
      ]),
    );
    const { Text, ...others } = counted;
    expect(Text).toEqual(['9時に起床。\n12時に昼食。']);
    expect(Object.values(others)).toEqual(Object.keys(others).map(() => ['']));
    expect(textKind.markdownOf({ markdown: '😀 >>3' })).toBe('😀 >>3');
  });
});

describe('Disclosure と Text', () => {
  it('Disclosure の要約は ▸ 見出し: 子の要約', () => {
    expect(disclosureKind.summarize({ summary: '今日のログ' }, ['A', 'B'])).toBe('▸ 今日のログ: A; B');
  });

  it('Text の要約は空白をまとめる', () => {
    expect(textKind.summarize({ markdown: '- 9時\n\n  - 12時\t昼' }, [])).toBe('- 9時 - 12時 昼');
  });

  it('Text の要約は 200 コードポイントちょうどなら切らない', () => {
    const text = '😀'.repeat(200);
    expect(textKind.summarize({ markdown: text }, [])).toBe(text);
  });

  it('Text の要約は 201 コードポイントから 200 で切って … を付ける', () => {
    expect(textKind.summarize({ markdown: '😀'.repeat(201) }, [])).toBe(`${'😀'.repeat(200)}…`);
  });

  it('Text の要約は前後の空白を落としてから数える', () => {
    expect(textKind.summarize({ markdown: `  ${'a'.repeat(200)}  ` }, [])).toBe('a'.repeat(200));
  });

  it.each([
    ['summary が空', { summary: '' }],
    ['summary が 81 文字', { summary: 'x'.repeat(81) }],
    ['open が boolean でない', { summary: 's', open: 'yes' }],
  ])('Disclosure: %s は落ちる', (_name, value) => {
    expect(disclosureKind.props.safeParse(value).success).toBe(false);
  });

  it('Disclosure: summary 80 文字と open は通り、open は省略できる', () => {
    expect(disclosureKind.props.safeParse({ summary: 'x'.repeat(80), open: true }).success).toBe(true);
    expect(disclosureKind.props.safeParse({ summary: 's' }).success).toBe(true);
  });

  it.each([
    ['markdown が空', { markdown: '' }],
    ['markdown が 4001 文字', { markdown: 'x'.repeat(4001) }],
  ])('Text: %s は落ちる', (_name, value) => {
    expect(textKind.props.safeParse(value).success).toBe(false);
  });

  it('Text: markdown 4000 文字は通る', () => {
    expect(textKind.props.safeParse({ markdown: 'x'.repeat(4000) }).success).toBe(true);
  });
});

describe('schema limits', () => {
  it.each([
    ['系列 9 本', line({ series: 9 })],
    ['501 点', line({ points: 501 })],
    ['offset の無い時刻', line({ t: '2026-12-20T00:00:00' })],
    ['秒の無い時刻', line({ t: '2026-12-20T00:00+09:00' })],
    ['2 月 30 日', line({ t: '2026-02-30T00:00:00+09:00' })],
    ['うるう秒', line({ t: '2026-12-31T23:59:60Z' })],
    ['NaN', line({ v: Number.NaN })],
    ['Infinity', line({ v: Number.POSITIVE_INFINITY })],
    ['棒 51 本', bar(51)],
    ['レーン 9 本', lanes(9, 1)],
    ['区間 501 個', lanes(1, 501)],
    ['end が start より前', timeline({ start: '2026-12-20T10:00:00+09:00', end: '2026-12-20T09:00:00+09:00' })],
  ])('%s は schema で落ちる', (_name, { schema, value }) => {
    expect(schema.safeParse(value).success).toBe(false);
  });

  it.each([
    ['系列 8 本', line({ series: 8 })],
    ['500 点', line({ points: 500 })],
    ['棒 50 本', bar(50)],
    ['レーン 8 本', lanes(8, 1)],
    ['区間 500 個', lanes(1, 500)],
    ['end が start と同じ', timeline({ start: '2026-12-20T10:00:00+09:00', end: '2026-12-20T10:00:00+09:00' })],
    ['offset が違っても同じ瞬間', timeline({ start: '2026-12-20T09:00:00+09:00', end: '2026-12-20T00:00:00Z' })],
    ['小文字の t と z', line({ t: '2026-12-20t00:00:00z' })],
  ])('%s は通る', (_name, { schema, value }) => {
    expect(schema.safeParse(value).success).toBe(true);
  });

  it('RFC 3339 でない時刻は、書き方を例で示す', () => {
    const { schema, value } = line({ t: '2026-12-20T00:00+09:00' });
    const result = schema.safeParse(value);
    const issue = result.success ? undefined : result.error.issues[0];
    expect(issue?.path).toEqual(['series', 0, 'points', 0, 't']);
    expect(issue?.message).toBe('must be an RFC 3339 date-time with seconds and an offset, e.g. 2026-12-20T09:00:00+09:00');
  });

  it('Timeline の end が start より前なら、問題は end の path に出る', () => {
    const { schema, value } = timeline({ start: '2026-12-20T10:00:00+09:00', end: '2026-12-20T09:00:00+09:00' });
    const result = schema.safeParse(value);
    const issue = result.success ? undefined : result.error.issues[0];
    expect(issue?.path).toEqual(['lanes', 0, 'spans', 0, 'end']);
    expect(issue?.message).toBe('end must not be before start');
  });

  it('空の系列・点・棒・レーン・区間は落ちる', () => {
    expect(lineKind.props.safeParse({ title: 't', series: [] }).success).toBe(false);
    expect(lineKind.props.safeParse({ title: 't', series: [{ name: 'a', points: [] }] }).success).toBe(false);
    expect(barKind.props.safeParse({ title: 't', bars: [] }).success).toBe(false);
    expect(timelineKind.props.safeParse({ title: 't', lanes: [] }).success).toBe(false);
    expect(timelineKind.props.safeParse({ title: 't', lanes: [{ name: 'a', spans: [] }] }).success).toBe(false);
  });

  it.each([
    ['title 0 文字', lineKind.props, { title: '', series: [series('a', 1)] }],
    ['title 81 文字', lineKind.props, { title: 'あ'.repeat(81), series: [series('a', 1)] }],
    ['unit 0 文字', lineKind.props, { title: 't', unit: '', series: [series('a', 1)] }],
    ['Bar の unit 0 文字', barKind.props, { title: 't', unit: '', bars: [{ label: 'a', value: 1 }] }],
    ['Stat の unit 0 文字', statKind.props, { label: 'a', value: 1, unit: '' }],
    ['unit 17 文字', lineKind.props, { title: 't', unit: 'u'.repeat(17), series: [series('a', 1)] }],
    ['系列名 0 文字', lineKind.props, { title: 't', series: [series('', 1)] }],
    ['系列名 41 文字', lineKind.props, { title: 't', series: [series('a'.repeat(41), 1)] }],
    ['棒の label 0 文字', barKind.props, { title: 't', bars: [{ label: '', value: 1 }] }],
    ['棒の label 41 文字', barKind.props, { title: 't', bars: [{ label: 'a'.repeat(41), value: 1 }] }],
    ['Bar の unit 17 文字', barKind.props, { title: 't', unit: 'u'.repeat(17), bars: [{ label: 'a', value: 1 }] }],
    ['Stat の label 0 文字', statKind.props, { label: '', value: 1 }],
    ['Stat の label 41 文字', statKind.props, { label: 'a'.repeat(41), value: 1 }],
    ['Stat の unit 17 文字', statKind.props, { label: 'a', value: 1, unit: 'u'.repeat(17) }],
    ['Stat の value が NaN', statKind.props, { label: 'a', value: Number.NaN }],
    ['Stat の delta が NaN', statKind.props, { label: 'a', value: 1, delta: Number.NaN }],
    ['Stat の value 文字列 41 文字', statKind.props, { label: 'a', value: 'a'.repeat(41) }],
    ['Stat の value 空文字', statKind.props, { label: 'a', value: '' }],
    ['Timeline の title 81 文字', timelineKind.props, { title: 'a'.repeat(81), lanes: [{ name: 'a', spans: [{ start: time(0), end: time(1) }] }] }],
    ['レーン名 41 文字', timelineKind.props, { title: 't', lanes: [{ name: 'a'.repeat(41), spans: [{ start: time(0), end: time(1) }] }] }],
    ['区間の label 41 文字', timelineKind.props, { title: 't', lanes: [{ name: 'a', spans: [{ start: time(0), end: time(1), label: 'a'.repeat(41) }] }] }],
    ['Group の direction が不正', groupKind.props, { direction: 'diagonal' }],
  ])('%s は落ちる', (_name, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
  });

  it.each([
    ['title 80 文字', lineKind.props, { title: 'あ'.repeat(80), unit: 'u'.repeat(16), series: [series('a'.repeat(40), 1)] }],
    ['Stat の label 40 文字', statKind.props, { label: 'a'.repeat(40), value: 'a'.repeat(40), unit: 'u'.repeat(16) }],
    ['Bar の label 40 文字', barKind.props, { title: 't', bars: [{ label: 'a'.repeat(40), value: -1 }] }],
    ['Timeline の名前 40 文字', timelineKind.props, { title: 't', lanes: [{ name: 'a'.repeat(40), spans: [{ start: time(0), end: time(1), label: 'a'.repeat(40) }] }] }],
    ['Group row', groupKind.props, { direction: 'row' }],
    ['Group column', groupKind.props, { direction: 'column' }],
  ])('%s は通る', (_name, schema, value) => {
    expect(schema.safeParse(value).success).toBe(true);
  });
});

describe('uiSpecShapeSchema', () => {
  const spec = { root: 'a', elements: { a: { type: 'Stat', props: { x: 1 }, children: ['b'] }, b: { type: 'Stat', props: {} } } };

  it('通る', () => {
    expect(uiSpecShapeSchema.safeParse(spec).success).toBe(true);
  });

  it('children は省略できる', () => {
    expect(uiSpecShapeSchema.safeParse({ root: 'a', elements: { a: { type: 'Stat', props: {} } } }).success).toBe(true);
  });

  it.each([
    ['root が無い', { elements: spec.elements }],
    ['elements が無い', { root: 'a' }],
    ['type が無い', { root: 'a', elements: { a: { props: {} } } }],
    ['children が文字列でない', { root: 'a', elements: { a: { type: 'X', props: {}, children: [1] } } }],
    ['配列でない', []],
  ])('%s は落ちる', (_name, value) => {
    expect(uiSpecShapeSchema.safeParse(value).success).toBe(false);
  });
});

describe('xLabelAngle on time charts', () => {
  const line = { title: 't', series: [{ name: 'a', points: [{ t: '2026-12-20T00:00:00+09:00', v: 1 }] }] };
  const timeline = { title: 't', lanes: [{ name: 'a', spans: [{ start: '2026-12-20T00:00:00+09:00', end: '2026-12-20T01:00:00+09:00' }] }] };

  it.each(['auto', 0, 30, 45, 60, 90] as const)('accepts %s on Line and Timeline', (xLabelAngle) => {
    expect(lineKind.props.safeParse({ ...line, xLabelAngle }).success).toBe(true);
    expect(timelineKind.props.safeParse({ ...timeline, xLabelAngle }).success).toBe(true);
  });

  it.each([15, -45, 180, '45', 'vertical'])('refuses %s', (xLabelAngle) => {
    expect(lineKind.props.safeParse({ ...line, xLabelAngle }).success).toBe(false);
    expect(timelineKind.props.safeParse({ ...timeline, xLabelAngle }).success).toBe(false);
  });

  it('is optional and keeps the summary unchanged', () => {
    expect(lineKind.props.safeParse(line).success).toBe(true);
    const parsed = lineKind.props.parse({ ...line, xLabelAngle: 45 });
    expect(lineKind.summarize(parsed, [])).toBe(lineKind.summarize(lineKind.props.parse(line), []));
  });

  it('tells bots when to use it', () => {
    expect(lineKind.description).toMatch(/xLabelAngle/);
    expect(timelineKind.description).toMatch(/xLabelAngle/);
  });
});
