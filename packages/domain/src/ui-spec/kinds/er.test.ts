import { describe, expect, it } from 'vitest';

import { checkUIFences } from '../validate';
import { erKind } from './er';

const table = (id: string, columns: readonly object[] = [{ name: 'id' }]) => ({ id, label: id, columns });
const relation = (from: string, to: string) => ({ from, to, fromCount: 'one', toCount: 'zeroOrMore' });
const repeat = <T>(count: number, item: (index: number) => T): T[] => Array.from({ length: count }, (_, index) => item(index));

const er = (over: object = {}) => ({ title: '板', entities: [table('threads'), table('posts')], relations: [relation('threads', 'posts')], ...over });

const issuesOf = (props: unknown) => {
  const parsed = erKind.props.safeParse(props);
  return parsed.success ? [] : parsed.error.issues.map(({ path, message }) => ({ path: path.join('.'), message }));
};
const pathsOf = (props: unknown): readonly string[] => issuesOf(props).map(({ path }) => path);
const summaryOf = (props: unknown): string => erKind.summarize(erKind.props.parse(props), []);

describe('ER props', () => {
  it('takes two tables and a relation, with and without the optional fields', () => {
    expect(issuesOf(er())).toEqual([]);
    expect(
      issuesOf(er({ direction: 'down', entities: [table('threads', [{ name: 'id', type: 'text', key: 'both' }]), table('posts')], relations: [{ ...relation('threads', 'posts'), label: '持つ' }] })),
    ).toEqual([]);
  });

  it('takes a table alone, a relation to itself, and several between the same two', () => {
    expect(issuesOf(er({ entities: [table('a')], relations: [] }))).toEqual([]);
    expect(issuesOf(er({ relations: [relation('posts', 'posts'), relation('threads', 'posts'), relation('posts', 'threads'), relation('threads', 'posts')] }))).toEqual([]);
  });

  it.each(['down', 'right'])('takes the direction %s', (direction) => {
    expect(issuesOf(er({ direction }))).toEqual([]);
  });

  it.each(['primary', 'foreign', 'both'])('takes the key %s', (key) => {
    expect(issuesOf(er({ entities: [table('a', [{ name: 'a', key }])], relations: [] }))).toEqual([]);
  });

  it.each(['one', 'zeroOrOne', 'oneOrMore', 'zeroOrMore'])('takes the count %s at both ends', (count) => {
    expect(issuesOf(er({ relations: [{ ...relation('threads', 'posts'), fromCount: count, toCount: count }] }))).toEqual([]);
  });

  it.each([
    ['entities', 20, (count: number) => er({ entities: repeat(count, (i) => table(`t${i}`)), relations: [] })],
    [
      'entities.0.columns',
      20,
      (count: number) =>
        er({
          entities: [
            table(
              'a',
              repeat(count, (i) => ({ name: `c${i}` })),
            ),
          ],
          relations: [],
        }),
    ],
    ['relations', 30, (count: number) => er({ relations: repeat(count, () => relation('threads', 'posts')) })],
    ['title', 80, (count: number) => er({ title: 'あ'.repeat(count) })],
    ['entities.0.id', 40, (count: number) => er({ entities: [{ ...table('a'), id: 'a'.repeat(count) }], relations: [] })],
    ['entities.0.label', 40, (count: number) => er({ entities: [{ ...table('a'), label: 'a'.repeat(count) }], relations: [] })],
    ['entities.0.columns.0.name', 40, (count: number) => er({ entities: [table('a', [{ name: 'a'.repeat(count) }])], relations: [] })],
    ['entities.0.columns.0.type', 40, (count: number) => er({ entities: [table('a', [{ name: 'a', type: 'a'.repeat(count) }])], relations: [] })],
    ['relations.0.label', 40, (count: number) => er({ relations: [{ ...relation('threads', 'posts'), label: 'a'.repeat(count) }] })],
  ])('takes %s up to %i and refuses one more', (path, limit, build) => {
    expect(issuesOf(build(limit))).toEqual([]);
    expect(pathsOf(build(limit + 1))).toEqual([path]);
  });

  it.each([
    ['no table', 'entities', er({ entities: [], relations: [] })],
    ['a table without columns', 'entities.0.columns', er({ entities: [table('a', [])], relations: [] })],
    ['an empty title', 'title', er({ title: '' })],
    ['an empty id', 'entities.0.id', er({ entities: [{ ...table('a'), id: '' }], relations: [] })],
    ['PK for a primary column', 'entities.0.columns.0.key', er({ entities: [table('a', [{ name: 'a', key: 'PK' }])], relations: [] })],
    ['an unknown count', 'relations.0.toCount', er({ relations: [{ ...relation('threads', 'posts'), toCount: '0..*' }] })],
    ['an unknown direction', 'direction', er({ direction: 'left' })],
  ])('refuses %s', (_name, path, props) => {
    expect(pathsOf(props)).toEqual([path]);
  });

  it.each([
    ['entities.0.label', er({ entities: [{ ...table('a'), label: ' ' }], relations: [] })],
    ['entities.0.columns.0.name', er({ entities: [table('a', [{ name: '\u3000\n' }])], relations: [] })],
    ['entities.0.columns.0.type', er({ entities: [table('a', [{ name: 'a', type: ' ' }])], relations: [] })],
    ['relations.0.label', er({ relations: [{ ...relation('threads', 'posts'), label: ' ' }] })],
  ])('refuses a blank text at %s', (path, props) => {
    expect(issuesOf(props)).toEqual([{ path, message: 'a name needs a character other than whitespace' }]);
  });

  it('refuses the same id twice, at the second table', () => {
    expect(issuesOf(er({ entities: [table('a'), table('b'), table('a')], relations: [] }))).toEqual([{ path: 'entities.2.id', message: 'id "a" is used twice' }]);
  });

  it('reports its own checks as custom issues', () => {
    const parsed = erKind.props.safeParse(er({ entities: [table('a'), table('a')], relations: [] }));
    expect(parsed.error?.issues.map(({ code }) => code)).toEqual(['custom']);
  });

  it('refuses the same column twice in a table, and takes it in two tables', () => {
    const twice = er({ entities: [table('a'), table('b', [{ name: 'id' }, { name: 'x' }, { name: 'id' }])], relations: [] });
    expect(issuesOf(twice)).toEqual([{ path: 'entities.1.columns.2.name', message: 'column "id" is used twice' }]);
  });

  it('refuses a relation whose end is no table', () => {
    expect(issuesOf(er({ relations: [relation('threads', 'x'), relation('y', 'posts')] }))).toEqual([
      { path: 'relations.0.to', message: 'unknown entity "x"' },
      { path: 'relations.1.from', message: 'unknown entity "y"' },
    ]);
  });

  it('reads __proto__ and constructor as any other id', () => {
    expect(issuesOf(er({ entities: [table('__proto__'), table('constructor')], relations: [relation('__proto__', 'constructor')] }))).toEqual([]);
    expect(issuesOf(er({ relations: [relation('threads', 'constructor')] }))).toEqual([{ path: 'relations.0.to', message: 'unknown entity "constructor"' }]);
  });
});

describe('ER summary', () => {
  it('writes each relation with the names of its tables and both counts', () => {
    const props = er({
      entities: [
        { ...table('t'), label: 'threads' },
        { ...table('p'), label: 'posts' },
      ],
      relations: [relation('t', 'p')],
    });
    expect(summaryOf(props)).toBe('ER「板」2 テーブル, 1 関係: threads 1—0..* posts');
  });

  it('writes the four counts', () => {
    const relations = [
      { ...relation('threads', 'posts'), fromCount: 'zeroOrOne', toCount: 'oneOrMore' },
      { ...relation('posts', 'threads'), fromCount: 'zeroOrMore', toCount: 'one' },
    ];
    expect(summaryOf(er({ relations }))).toBe('ER「板」2 テーブル, 2 関係: threads 0..1—1..* posts; posts 0..*—1 threads');
  });

  it('stops after the names of the parts when there is no relation', () => {
    expect(summaryOf(er({ relations: [] }))).toBe('ER「板」2 テーブル, 0 関係');
  });

  it('writes six relations and counts the rest', () => {
    const lines = (count: number) => repeat(count, () => 'threads 1—0..* posts').join('; ');
    const relations = (count: number) => ({ relations: repeat(count, () => relation('threads', 'posts')) });
    expect(summaryOf(er(relations(6)))).toBe(`ER「板」2 テーブル, 6 関係: ${lines(6)}`);
    expect(summaryOf(er(relations(8)))).toBe(`ER「板」2 テーブル, 8 関係: ${lines(6)}; ほか 2 関係`);
  });
});

describe('ER in a post', () => {
  it('counts 10 for each table and relation, and 1 for each column', () => {
    const props = er({ entities: [table('threads', [{ name: 'a' }, { name: 'b' }]), table('posts')] });
    expect(erKind.drawnValues?.(erKind.props.parse(props))).toBe(33);
  });

  // 20 tables of 20 columns and 30 relations are 900.
  it('takes four at every limit in one post, and refuses the fifth', () => {
    const full = {
      type: 'ER',
      props: er({
        entities: repeat(20, (i) =>
          table(
            `t${i}`,
            repeat(20, (n) => ({ name: `c${n}` })),
          ),
        ),
        relations: repeat(30, () => relation('t0', 't1')),
      }),
    };
    const post = (count: number): string => {
      const ids = repeat(count, (i) => `e${i}`);
      const spec = { root: 'g', elements: { g: { type: 'Group', props: { direction: 'column' }, children: ids }, ...Object.fromEntries(ids.map((id) => [id, full])) } };
      return `\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``;
    };
    expect(checkUIFences(post(4)).isOk()).toBe(true);
    expect(checkUIFences(post(5)).isErr()).toBe(true);
  });
});
