import type { List, ListItem, Nodes, Root } from 'mdast';
import { defaultHandlers, toHast } from 'mdast-util-to-hast';
import { describe, expect, it } from 'vitest';
import { linearListItem } from './linear-list-item';

const item = (fields: Partial<ListItem> = {}): ListItem => ({ type: 'listItem', spread: false, children: [{ type: 'paragraph', children: [{ type: 'text', value: 'a' }] }], ...fields });
const list = (children: List['children'], fields: Partial<List> = {}): List => ({ type: 'list', spread: false, children, ...fields });
const root = (...children: Root['children']): Root => ({ type: 'root', children });

const twoParagraphs = [...item().children, ...item().children];
const withoutSpread = (children: ListItem['children']): ListItem => ({ type: 'listItem', children });

describe('linearListItem', () => {
  const cases: readonly (readonly [string, Nodes])[] = [
    ['a list without blank lines', root(list([item(), item()]))],
    ['a list with blank lines', root(list([item(), item()], { spread: true }))],
    ['a list with blank lines in one item', root(list([item(), item({ spread: true }), item()]))],
    ['items that do not say, with one child each', root(list([withoutSpread(item().children), item({ spread: null })]))],
    ['items that do not say, one with two children', root(list([item(), withoutSpread(twoParagraphs)]))],
    ['an item with two children that says it has no blank lines', root(list([item({ children: twoParagraphs })]))],
    ['tasks', root(list([item({ checked: true }), item({ checked: false, spread: true })]))],
    ['lists in items, each on its own', root(list([item({ children: [list([item({ spread: true })])] }), item({ children: [list([item()])] })]))],
    ['an item alone', item({ spread: true })],
    ['an item in no list', { type: 'blockquote', children: [item({ spread: true })] as never }],
  ];

  it.each(cases)('makes the same elements as the default handler: %s', (_name, tree) => {
    expect(toHast(tree, { handlers: { listItem: linearListItem } })).toEqual(toHast(tree, { handlers: { listItem: defaultHandlers.listItem } }));
  });

  it('looks at each item of a list once', () => {
    let looks = 0;
    const watched = (): ListItem =>
      Object.defineProperty(item(), 'spread', {
        get: () => {
          looks = looks + 1;
          return false;
        },
      });

    toHast(root(list(Array.from({ length: 50 }, watched))), { handlers: { listItem: linearListItem } });

    expect(looks).toBe(50);
  });
});
