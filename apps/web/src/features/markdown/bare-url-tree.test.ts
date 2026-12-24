import type { Link, LinkReference, Paragraph, PhrasingContent, Root, Text } from 'mdast';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { describe, expect, it } from 'vitest';
import { linkBareURLs } from './bare-url-tree';

const text = (value: string): Text => ({ type: 'text', value });
const paragraph = (...children: PhrasingContent[]): Paragraph => ({ type: 'paragraph', children });

const show = (node: PhrasingContent): string => {
  if (node.type === 'link') return `<${node.url}|${node.children.map(show).join('')}>`;
  return node.type === 'text' ? node.value : `(${node.type})`;
};
const read = (value: string): readonly string[] => linkBareURLs(paragraph(text(value))).children.map(show);

const readPlain = (value: string): readonly string[] => {
  let shown: readonly string[] = [];
  const capture = () => (tree: Root) => {
    shown = tree.children.flatMap((child) => (child.type === 'paragraph' ? child.children.map(show) : []));
  };
  renderToString(createElement(Markdown, { remarkPlugins: [remarkGfm, capture] }, value));
  return shown;
};

describe('linkBareURLs', () => {
  // The `[` leaves the text to the pass of remark-gfm.
  it.each([
    'https://E.TEST/A http://E.B',
    'https://a_b.c_d.e.test/x',
    'https://a_b.e.test',
    'https://a.b_c.test',
    'http://a.b.c.d.e/f',
    'https://e.test/((a)b)c).',
    'https://e.test/((a),(b)))',
    'https://e.test/a)(b',
    'mailto:me@mail.example.test me@mail.example.test',
    'me@e1.test me@e.test1 mailto:me@example.t-',
    'xmpp:me@mail.example.test/Room xmpp:me@example.test/a.b/C',
    'xmpp:me@example.test/a1 xmpp:me@example.test/ xmpp:me@example.test1/a',
    'xmpp:me@example.test/room@x xmpp:me@example.test@x',
  ])('links %s as remark-gfm does', (value) => {
    expect(read(`[ ${value}`)).toEqual(readPlain(`[ ${value}`));
  });

  it.each([
    ['x https://e.test/a. y', ['x ', '<https://e.test/a|https://e.test/a>', '. y']],
    ['www.e.test/a。www.e.test', ['<http://www.e.test/a|www.e.test/a>', '。', '<http://www.e.test|www.e.test>']],
    ['WWW.e.test HTTPS://e.test', ['<http://WWW.e.test|WWW.e.test>', ' ', '<HTTPS://e.test|HTTPS://e.test>']],
    ['https://e.test/(a),) b', ['<https://e.test/(a)|https://e.test/(a)>', ',) b']],
    ['https://e.test/((a.).).) b', ['<https://e.test/((a.).)|https://e.test/((a.).)>', '.) b']],
    ['me@e.test mailto:me@e.test', ['<mailto:me@e.test|me@e.test>', ' ', '<mailto:me@e.test|mailto:me@e.test>']],
    ['xmpp:me@e.test/a.b xmpp:me@e.test', ['<xmpp:me@e.test/a.b|xmpp:me@e.test/a.b>', ' ', '<xmpp:me@e.test|xmpp:me@e.test>']],
  ])('links %s', (value, expected) => {
    expect(read(value)).toEqual(expected);
  });

  it.each([
    'あhttps://e.test/a',
    'awww.e.test',
    'https://e',
    'https://-e.test',
    'https://a_b.test',
    'https://e.b_c',
    'www.-.-',
    'me@e.test1',
    'me@e.a-',
    'mailto:me@e.b_',
    'xmpp:me@e.test/1',
    'xmpp:me@e.test/a@b',
  ])('keeps the node of %s, which is no link', (value) => {
    const node = text(value);
    expect(linkBareURLs(paragraph(node)).children[0]).toBe(node);
  });

  // The last two labels decide: a start they do not refuse is still found after one they do.
  it.each([
    ['www.a_www.b', ['www.a_', '<http://www.b|www.b>']],
    ['www.a.b_www.c', ['www.a.b_', '<http://www.c|www.c>']],
    ['www._._ www.c', ['www._._ ', '<http://www.c|www.c>']],
  ])('goes on after a refused start in %s', (value, expected) => {
    expect(read(value)).toEqual(expected);
  });

  it('links in every kind of parent but a link', () => {
    const inside = text('https://e.test');
    const link: Link = { type: 'link', url: '/x', children: [inside] };
    const reference: LinkReference = { type: 'linkReference', identifier: 'x', referenceType: 'full', children: [inside] };
    const tree = linkBareURLs(paragraph(link, reference, { type: 'strong', children: [inside] }));
    expect(tree.children.slice(0, 2)).toEqual([link, reference]);
    expect(tree.children[2]).toMatchObject({ type: 'strong', children: [{ type: 'link', url: 'https://e.test' }] });
  });
});
