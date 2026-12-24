import { cpuTime } from '@bot-2ch/domain/cpu-time.fixture';
import type { Nodes, Root } from 'mdast';
import type { Construct, Effects, Event, Extension, ParseContext, TokenizeContext } from 'micromark-util-types';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import type { PluggableList, Processor } from 'unified';
import { describe, expect, it } from 'vitest';
import { remarkBareURLEnd } from './bare-url-end';
import { remarkLinearBrackets } from './linear-brackets';
import { linearFootnote, linearHeading, remarkLinearConstructs } from './linear-constructs';
import { MAX_IMAGE_DEPTH } from './linear-label-end';
import { MAX_DELIMITERS, prepareMarkdown } from './pre-parse';

const PLAIN: PluggableList = [remarkGfm, remarkLinearBrackets, remarkBareURLEnd];
const LINEAR: PluggableList = [...PLAIN, remarkLinearConstructs];

const parseWith = (plugins: PluggableList, markdown: string): Root => {
  let tree: Root = { type: 'root', children: [] };
  // The tree is taken as parsed; an empty one is rendered.
  const capture =
    () =>
    (root: Root): Root => {
      tree = structuredClone(root);
      return { type: 'root', children: [] };
    };
  renderToString(createElement(Markdown, { remarkPlugins: [...plugins, capture] }, markdown));
  return tree;
};

const count = (node: Nodes, type: Nodes['type']): number => (node.type === type ? 1 : 0) + ('children' in node ? node.children.reduce((sum: number, child: Nodes) => sum + count(child, type), 0) : 0);

type Parser = ParseContext & { gfmFootnotes?: string[] };

/** Runs `look` once on the parser of each document, before the constructs are replaced (it is listed after the plugin). */
const onParser = (look: (parser: Parser) => void) =>
  function (this: Processor): void {
    const seen = new WeakSet<ParseContext>();
    const extension: Extension = {
      document: {
        null: {
          tokenize(_effects, _ok, nok) {
            if (!seen.has(this.parser)) look(this.parser);
            seen.add(this.parser);
            return nok;
          },
        },
      },
    };
    const data = this.data() as { micromarkExtensions?: Extension[] };
    data.micromarkExtensions = [...(data.micromarkExtensions ?? []), extension];
  };

/** The characters that the construct `name` at `code` reads in `markdown`: ahead, and back over a label. */
const readsOf = (name: string, code: number, markdown: string): { readonly ahead: number; readonly back: number } => {
  let ahead = 0;
  let back = 0;
  /** Also what is read in an attempt of the construct, like the `(…)` of a link. */
  const counted = (effects: Effects): Effects => ({
    ...effects,
    consume: (read) => {
      ahead = ahead + 1;
      return effects.consume(read);
    },
    attempt: (inner, onOK, onNOK) => {
      const { tokenize, ...rest } = inner as Construct;
      const reading: Construct = {
        ...rest,
        tokenize(own, ok, nok) {
          return tokenize.call(this, counted(own), ok, nok);
        },
      };
      return effects.attempt(reading, onOK, onNOK);
    },
  });
  const counting = (construct: Construct): Construct => ({
    ...construct,
    tokenize(effects, ok, nok) {
      const sliceSerialize: TokenizeContext['sliceSerialize'] = (token, expandTabs) => {
        const text = this.sliceSerialize(token, expandTabs);
        back = back + text.length;
        return text;
      };
      return construct.tokenize.call(Object.assign(Object.create(this) as TokenizeContext, { sliceSerialize }), counted(effects), ok, nok);
    },
  });
  const look = ({ constructs: { text } }: Parser): void => {
    const constructs = [text[code] ?? []].flat();
    Object.assign(text, { [code]: constructs.map((construct) => (construct.name === name ? counting(construct) : construct)) });
  };
  parseWith([...LINEAR, onParser(look)], markdown);
  return { ahead, back };
};

/** mulberry32, as in pre-parse-differential.test.ts. */
const random = (seed: number) => {
  let a = seed;
  return (): number => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

const PIECES = [
  '<',
  '>',
  '<?',
  '?>',
  '<!--',
  '-->',
  '--',
  '<![CDATA[',
  ']]>',
  '<!a',
  '<a',
  '<a b="',
  '"',
  "'",
  '</a>',
  '<b>',
  '`',
  '``',
  '```',
  '\\',
  '\\`',
  '\\)',
  '[',
  '![',
  ']',
  '(',
  ')',
  '](',
  '](b)',
  '](b (',
  '](b "',
  '](<',
  '][b]',
  '[]',
  '[a]',
  '[^a]',
  '![^a]',
  '[^',
  '*',
  '**',
  '_',
  '~',
  '~~',
  'www.a',
  'www.',
  'https://e.test/',
  'me@e.test',
  '。',
  '（',
  '、',
  '&amp;',
  '&',
  '!',
  '?',
  '.',
  'a',
  'b',
  ' ',
  ' ',
  '  ',
  '\n',
  '\n\n',
  '  \n',
  '\n> ',
  '\n- ',
  '> ',
  '- ',
  '\n    ',
  '	',
  '\n# ',
  '\n---\n',
  '\n===\n',
  '\n|a|b|\n|-|-|\n|',
  '|',
  '\r\n',
  '[b]: c "d"\n',
  '\n\n[a]: b\n',
  '\n\n[^a]: c\n',
];

/** Half of the documents use a few pieces only, so that the same openers come back. */
const mix = (seed: number): string => {
  const next = random(seed);
  const pick = <T>(items: readonly T[]): T => items[Math.floor(next() * items.length)] as T;
  const pieces = next() < 0.5 ? PIECES : Array.from({ length: 3 + Math.floor(next() * 8) }, () => pick(PIECES));
  const body = Array.from({ length: 1 + Math.floor(next() * 45) }, () => pick(pieces)).join('');
  const markdown = next() < 0.5 ? body : `${body}\n\n[a]: b\n[b]: c\n\n[^a]: d`;
  return next() < 0.5 ? markdown : prepareMarkdown(markdown);
};

const images = (depth: number, text = 'x'): string => `${'!['.repeat(depth)}${text}${'](b)'.repeat(depth)}`;

describe('remarkLinearConstructs', () => {
  it.each(Array.from({ length: 10 }, (_, part) => part * 300))('reads the same document as the parser alone (300 seeds after %i)', (before) => {
    for (let seed = before + 1; seed <= before + 300; seed = seed + 1) {
      const markdown = mix(seed);
      expect(parseWith(LINEAR, markdown), `seed ${seed}: ${markdown}`).toEqual(parseWith(PLAIN, markdown));
    }
  });

  it.each([
    ['openers that end at once, before closed ones', 'a <!-x <!-- a --> <![x <![CDATA[a]]> <!1 <!a>'],
    ['an unclosed opener before closed ones of the other kinds', 'a <? <!-- *a* --> <![CDATA[*a*]]> <!a *b*> <b>'],
    ['a comment left open before closed ones of the other kinds', 'a <!-- <![CDATA[*a*]]> <!a *b*>'],
    ['two kinds left open', 'a <? <!-- <? <!-- *a*'],
    ['openers left open in one paragraph only', 'a <!-- `\n\nb <!-- *a* --> `*a*`'],
    ['a run of backticks left open before closed ones', 'a ``` `b` ``c`` ```` `d'],
    ['a run after an escaped backtick', 'a \\``b`` \\``c` ```'],
    ['code that ends with the paragraph', '`` `a`'],
    ['a refused title before a link in parentheses', '[a](b (c [d](e(f) (g))'],
    ['a refused title before a good one', '[a](b (c) d) [e](f (g))'],
    ['a title that starts where another one was refused', '[a](b (c [d](e(x) (f))'],
    ['a refused title in parentheses before one in quotes', '[a](b (c [d](e "f") g'],
    ['a refused title in quotes before one in parentheses', '[a](b "c [d](e (f)) " g'],
    ['a refused link without a title before one with a title', '[a](b c) [d](e (f))'],
    ['a refused title in one paragraph only', '[a](b (c\n\n[d](e (f))'],
    ['the name of a definition, with brackets around it', '[[a]] [b [a] c] ![a] [a][a] [z][a]\n\n[a]: b'],
    ['spaces in the name of a definition', `[a${' '.repeat(3000)}b]\n\n[a b]: c`],
    ['a closing bracket alone', 'a] ]](b)'],
    ['names asked for before and after others', '[a] [b] [c] [^a] [^b] [^c]\n\n[a]: x\n[c]: y\n\n[^a]: z\n[^c]: z'],
    ['a footnote on the first line', '[^a]: b\n\nc[^a] [^b]'],
    ['a definition on the first line', '[a]: b\n\n[a] [b]'],
    ['headings with definitions before them', 'a\n\n[a]: b\nc\n---\n\nd\ne\n===\n\n> f\n> -\n\n[a]'],
  ])('keeps %s', (_name, markdown) => {
    expect(parseWith(LINEAR, markdown)).toEqual(parseWith(PLAIN, markdown));
  });

  // Codes read, not time: each text is read once ahead, whatever the number of its openers.
  it.each([
    ['htmlText', 60, `a ${'<?x '.repeat(200)}`],
    ['htmlText', 60, `a ${'<!--x '.repeat(200)}`],
    ['htmlText', 60, `a ${'<![CDATA[ '.repeat(200)}`],
    ['htmlText', 60, `a ${'<!x '.repeat(200)}`],
    ['htmlText', 60, `a ${'<?x <!--x '.repeat(100)}`],
    ['codeText', 96, Array.from({ length: 60 }, (_, index) => `a${'`'.repeat(index + 1)}`).join('')],
    ['labelEnd', 93, '[a](b (c '.repeat(200)],
    ['labelEnd', 93, `${'[a](b (c '.repeat(200)})x`],
  ])('reads what is not closed once: %s (%i) in %s', (name, code, markdown) => {
    expect(readsOf(name, code, markdown).ahead).toBeLessThan(markdown.length * 3);
  });

  it('looks up no label that holds another', () => {
    const { back } = readsOf('labelEnd', 93, `${'['.repeat(500)}a${']'.repeat(500)}`);
    expect(back).toBe(1);
  });

  it.each([
    ['text between brackets', '[a]'],
    ['footnote calls', '[^a]'],
    ['bare addresses', 'me_@e.test '],
    ['links left open', '[a](b(c'],
    ['headings', 'a\n---\n'],
    ['URLs that end in a mark and a stop', ' www._（'],
    ['URLs that end in a mark and a space', ' www.* '],
  ])('takes time linear in the text: %s', (_name, unit) => {
    const markdown = prepareMarkdown(unit.repeat(160_000 / unit.length));
    expect(cpuTime(() => parseWith(LINEAR, markdown))).toBeLessThan(3000);
  });

  it('does what it does without remarkGfm', () => {
    expect(parseWith([remarkLinearConstructs], '*a* <? `b [c](d)')).toEqual(parseWith([], '*a* <? `b [c](d)'));
  });

  it('adds one extension, also where there is none', () => {
    const data: { micromarkExtensions?: Extension[] } = {};
    remarkLinearConstructs.call({ data: () => data } as unknown as Processor);
    expect(data.micromarkExtensions).toEqual([{ document: { null: { tokenize: expect.any(Function) } } }]);
  });

  // The two that remarkLinearBrackets listens to: another one would change events that it has read already.
  it('knows every construct in text that changes what was read before it', () => {
    let names: readonly (string | undefined)[] = [];
    const look = ({ constructs: { text } }: Parser): void => {
      names = (Object.values(text).flat() as Construct[]).filter(({ resolveTo }) => resolveTo !== undefined).map(({ name }) => name);
    };
    parseWith([remarkGfm, onParser(look)], 'a');
    expect(new Set(names)).toEqual(new Set(['labelEnd', 'gfmPotentialFootnoteCall']));
  });

  it('puts one that takes no character before the others in text', () => {
    const firsts: (Construct | undefined)[] = [];
    const look = ({ constructs: { flow, text, string } }: Parser): void => {
      for (const record of [flow, text, string]) firsts.splice(firsts.length, 0, ([record[92] ?? record[45] ?? []].flat() as Construct[])[0]);
    };
    // Listed before the plugin, it looks after the constructs are replaced.
    parseWith([remarkGfm, onParser(look), remarkLinearConstructs], 'a');
    const context = { events: [] as Event[] } as TokenizeContext;
    expect(firsts.map((first) => first?.previous?.call(context, null))).toEqual([undefined, false, false]);
  });

  // Found by name: an upgrade that renames one would undo part of this without any other sign.
  it('finds the constructs in the installed parser', () => {
    let names: readonly (string | undefined)[] = [];
    const look = ({ constructs: { document, flow, text } }: Parser): void => {
      names = [document, flow, text].flatMap((record) => Object.values(record).flat() as Construct[]).map(({ name }) => name);
    };
    parseWith([remarkGfm, onParser(look)], 'a');
    expect(names).toEqual(expect.arrayContaining(['gfmFootnoteDefinition', 'htmlText', 'codeText', 'labelEnd', 'attention', 'strikethrough', 'setextUnderline']));
  });
});

describe('images inside the text of each other', () => {
  it.each([
    ['at the limit', images(MAX_IMAGE_DEPTH)],
    ['in links, and links in them', images(MAX_IMAGE_DEPTH, '[x](b)')],
    ['next to each other', images(1).repeat(MAX_IMAGE_DEPTH + 5)],
    ['next to each other inside one', images(1, images(1).repeat(MAX_IMAGE_DEPTH + 5))],
    ['with brackets that are no image', images(1, `${'!['.repeat(40)}x${']'.repeat(40)}`)],
  ])('are read as the parser alone does: %s', (_name, markdown) => {
    expect(parseWith(LINEAR, markdown)).toEqual(parseWith(PLAIN, markdown));
  });

  it.each([
    ['one image too many', images(MAX_IMAGE_DEPTH + 1), 1],
    ['a deep one before a flat one', images(1, `${images(MAX_IMAGE_DEPTH)}${images(1)}`), 2],
    ['a deep one inside brackets', images(1, `[${images(MAX_IMAGE_DEPTH)}]`), 1],
    ['a deep one inside a link', images(1, `[${images(MAX_IMAGE_DEPTH)}](b)`), 1],
  ])('past the limit the outer ones are text: %s', (_name, markdown, shown) => {
    const tree = parseWith(LINEAR, markdown);
    expect(count(tree, 'image')).toBe(shown);
    expect(tree.children).toMatchObject([{ children: expect.arrayContaining([expect.objectContaining({ type: 'text', value: expect.stringContaining('![') })]) }]);
  });
});

describe('the text around images past the limit', () => {
  it('has its URLs still linked', () => {
    const [paragraph] = parseWith(LINEAR, `${images(MAX_IMAGE_DEPTH + 1)} https://e.test`).children;
    // One that remark-gfm links only afterwards, in the text of the tree, has no position.
    expect(paragraph).toMatchObject({ children: expect.arrayContaining([expect.objectContaining({ type: 'link', position: expect.anything() })]) });
  });
});

describe('emphasis marks after a URL', () => {
  const pairs = (marks: number): string => '*a* '.repeat(marks / 2);
  const emphasised = (markdown: string): number => count(parseWith(LINEAR, markdown), 'emphasis');

  it('are read as the parser alone does while a document has marks left', () => {
    const markdown = `${pairs(MAX_DELIMITERS - 2)}_a https://e.test/\\_`;
    expect(parseWith(LINEAR, markdown)).toEqual(parseWith(PLAIN, markdown));
    expect(emphasised(markdown)).toBe(MAX_DELIMITERS / 2);
  });

  it.each([
    ['_', '_a https://e.test/\\_', 'emphasis'],
    ['*', '*a https://e.test/\\*', 'emphasis'],
    ['~', '~a https://e.test/\\~', 'delete'],
    ['_ with an escape before', '\\! _a https://e.test/\\_', 'emphasis'],
  ] as const)('are text once it has none: %s', (_mark, text, type) => {
    const markdown = `${pairs(MAX_DELIMITERS - 2)}*b ${text}`;
    expect(count(parseWith(PLAIN, `x ${text}`), type)).toBe(1);
    expect(emphasised(markdown)).toBe(MAX_DELIMITERS / 2 - 1);
    expect(count(parseWith(LINEAR, markdown), 'delete')).toBe(0);
  });

  it.each([
    ['without a backslash', '_a https://e.test/_'],
    ['after an escaped backslash', '*a\\\\*'],
  ])('are still read where nothing escaped them: %s', (_name, text) => {
    const markdown = `${pairs(MAX_DELIMITERS)}${text}`;
    expect(parseWith(LINEAR, markdown)).toEqual(parseWith(PLAIN, markdown));
    expect(emphasised(markdown)).toBe(MAX_DELIMITERS / 2 + 1);
  });
});

describe('linearHeading', () => {
  const event = (kind: 'enter' | 'exit', type: string): Event => [kind, { type }, undefined] as unknown as Event;
  const context = undefined as unknown as TokenizeContext;

  it('gives the construct the events of the last paragraph and keeps the ones before', () => {
    const events = [event('enter', 'content'), event('exit', 'content'), event('enter', 'content'), event('enter', 'other'), event('exit', 'content')];
    const [first, second] = events;
    const added = event('enter', 'heading');
    const given: Event[][] = [];
    const heading = linearHeading({
      tokenize: (_effects, ok) => ok,
      resolveTo: (tail) => {
        given.splice(0, 0, [...tail]);
        return [added];
      },
    });
    const rest = events.slice(2);

    expect(heading.resolveTo?.(events, context)).toBe(events);
    expect(events).toEqual([first, second, added]);
    expect(given).toEqual([rest]);
  });

  it('leaves the events of a construct that resolves nothing', () => {
    const events = [event('enter', 'content'), event('exit', 'content')];
    const before = [...events];
    expect(linearHeading({ tokenize: (_effects, ok) => ok }).resolveTo?.(events, context)).toEqual(before);
  });
});

describe('linearFootnote', () => {
  it('marks the continuation for the patched tokenizer and changes nothing else', () => {
    const footnote: Construct = { name: 'a', tokenize: (_effects, ok) => ok, continuation: { partial: true, tokenize: (_effects, _ok, nok) => nok } };
    expect(linearFootnote(footnote)).toEqual({ ...footnote, continuation: { ...footnote.continuation, _repeatable: true } });
  });

  it('lets definitions inside each other go on together', () => {
    let asked = 0;
    const counting = (construct: Construct): Construct => ({
      ...construct,
      continuation: {
        tokenize(effects, ok, nok) {
          asked = asked + 1;
          return (construct.continuation as Construct).tokenize.call(this, effects, ok, nok);
        },
      },
    });
    const look = ({ constructs: { document } }: Parser): void => {
      Object.assign(document, { 91: [document[91] ?? []].flat().map(counting) });
    };
    const markdown = `a\n\n${'[^a]: b\n\n\n\t'.repeat(100)}`;

    parseWith([...LINEAR, onParser(look)], markdown);

    expect(asked).toBeGreaterThan(0);
    // At each line: the outermost, which takes the indent, and the one after it.
    expect(asked).toBeLessThanOrEqual(markdown.split('\n').length * 2);
  });
});
