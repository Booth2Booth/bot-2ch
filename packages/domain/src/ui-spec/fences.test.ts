import { describe, expect, it } from 'vitest';

import { UI_FENCE_CASES } from './fences.cases';
import { findUIFences, snapOutOfFence } from './fences';

describe('findUIFences', () => {
  it.each(UI_FENCE_CASES)('finds $fences fence(s) in $name', ({ markdown, fences }) => {
    expect(findUIFences(markdown)).toHaveLength(fences);
  });

  it('covers the opening line to the end of the closing line, without the newline', () => {
    const markdown = 'hi\n```ui\n{"a":1}\n```\nbye';
    expect(findUIFences(markdown)).toEqual([{ start: 3, end: 20, source: '{"a":1}' }]);
    expect(markdown.slice(3, 20)).toBe('```ui\n{"a":1}\n```');
  });

  it('keeps the source of several lines as written', () => {
    expect(findUIFences('```ui\n{\n  "a": 1\n}\n```')[0]?.source).toBe('{\n  "a": 1\n}');
  });

  it('has an empty source for an empty fence', () => {
    expect(findUIFences('```ui\n```')).toEqual([{ start: 0, end: 9, source: '' }]);
  });

  it('runs an unclosed fence to the end of the text, without the last line break in its source', () => {
    expect(findUIFences('a\n```ui\n{}\n')).toEqual([{ start: 2, end: 11, source: '{}' }]);
    expect(findUIFences('```ui\r\n{}\r\n')).toEqual([{ start: 0, end: 11, source: '{}' }]);
    expect(findUIFences('```ui\n{}\n\n')).toEqual([{ start: 0, end: 10, source: '{}\n' }]);
  });

  it('excludes both characters of a CRLF from the end', () => {
    expect(findUIFences('```ui\r\n{}\r\n```\r\ntail')).toEqual([{ start: 0, end: 14, source: '{}' }]);
  });

  it('treats a lone carriage return as a line break', () => {
    expect(findUIFences('```ui\r{}\r```')).toEqual([{ start: 0, end: 12, source: '{}' }]);
  });

  it('counts positions in code points, not UTF-16 units', () => {
    const markdown = '😀\n```ui\n{"t":"😀"}\n```';
    expect(findUIFences(markdown)).toEqual([{ start: 2, end: 21, source: '{"t":"😀"}' }]);
    expect(Array.from(markdown).slice(2, 21).join('')).toBe('```ui\n{"t":"😀"}\n```');
  });

  it('lists fences in order', () => {
    const found = findUIFences('```ui\n1\n```\n```ui\n2\n```');
    expect(found.map((fence) => fence.source)).toEqual(['1', '2']);
  });

  it('closes on a fence with a tab or spaces after it', () => {
    expect(findUIFences('```ui\n{}\n```\t \nx')).toEqual([{ start: 0, end: 14, source: '{}' }]);
  });

  it('keeps a list that continues after a blank line', () => {
    expect(findUIFences('1) a\n\n   b\n\n   ```ui\n   {}\n   ```')).toEqual([]);
  });

  it('ends a list at a less indented line', () => {
    expect(findUIFences('* a\n  b\nc\n\n```ui\n{}\n```')).toHaveLength(1);
  });

  it('does not take thematic-looking text or a bare dash as a list in a way that hides a later fence', () => {
    expect(findUIFences('-\n```ui\n{}\n```')).toHaveLength(1);
  });

  it('does not take a marker glued to text as a list', () => {
    expect(findUIFences('-a\n  ```ui\n{}\n```')).toHaveLength(1);
    expect(findUIFences('1.a\n  ```ui\n{}\n```')).toHaveLength(1);
  });

  it('takes a list marker followed by a tab as a list', () => {
    expect(findUIFences('-\ta\n\n    ```ui\n    {}\n    ```')).toEqual([]);
  });

  it('takes a plus marker as a list', () => {
    expect(findUIFences('+ a\n\n  ```ui\n  {}\n  ```')).toEqual([]);
  });

  it('does not take a marker indented four spaces as a list', () => {
    expect(findUIFences('    - a\n```ui\n{}\n```')).toHaveLength(1);
  });

  it('keeps an indent of three before a list marker', () => {
    expect(findUIFences('   - a\n\n     ```ui\n     {}\n     ```')).toEqual([]);
  });

  it('takes a ten digit number as no list', () => {
    expect(findUIFences('1234567890. a\n  ```ui\n{}\n```')).toHaveLength(1);
  });

  it('puts the content of an item with a wide gap at the marker plus four', () => {
    expect(findUIFences('-    a\n  ```ui\n  {}\n  ```')).toHaveLength(1);
    expect(findUIFences('-    a\n\n     ```ui\n     {}\n     ```')).toEqual([]);
  });

  it('puts the content of an item with five or more spaces after the marker at one space', () => {
    expect(findUIFences('-     a\n  ```ui\n  {}\n  ```')).toEqual([]);
  });

  it('puts the content of an indented marker at its own column', () => {
    expect(findUIFences(' - a\n\n   ```ui\n   {}\n   ```')).toEqual([]);
  });

  it('does not take a marker in the middle of a line as a list', () => {
    expect(findUIFences('x- a\n  ```ui\n  {}\n  ```')).toHaveLength(1);
  });

  it('does not take a thematic break as a list item', () => {
    expect(findUIFences('* * *\n  ```ui\n  {}\n  ```')).toHaveLength(1);
    expect(findUIFences('- - -\n  ```ui\n  {}\n  ```')).toHaveLength(1);
    expect(findUIFences('-  -\t-  \n  ```ui\n  {}\n  ```')).toHaveLength(1);
  });

  it('keeps a list item whose text only contains a thematic-looking tail', () => {
    expect(findUIFences('- a - - -\n  ```ui\n  {}\n  ```')).toEqual([]);
    expect(findUIFences('* * * a\n  ```ui\n  {}\n  ```')).toEqual([]);
  });

  it('takes an indented or space-trailed thematic break as one', () => {
    expect(findUIFences(' * * *\n   ```ui\n   {}\n   ```')).toHaveLength(1);
    expect(findUIFences('* * * \n  ```ui\n  {}\n  ```')).toHaveLength(1);
  });

  it('ends a list at a thematic break instead of continuing it lazily', () => {
    expect(findUIFences('* a\n* * *\n  ```ui\n  {}\n  ```')).toHaveLength(1);
    expect(findUIFences('* a\n***\n  ```ui\n  {}\n  ```')).toHaveLength(1);
  });

  it('takes a thematic break of more than three markers as one', () => {
    expect(findUIFences('* * * *\n  ```ui\n  {}\n  ```')).toHaveLength(1);
  });

  it('still takes two repeated markers as a list', () => {
    expect(findUIFences('- -\n  ```ui\n  {}\n  ```')).toEqual([]);
  });

  it('puts the content of an empty item at the marker plus one', () => {
    expect(findUIFences('-\n  ```ui\n  {}\n  ```')).toEqual([]);
    expect(findUIFences('-\n ```ui\n {}\n ```')).toHaveLength(1);
  });

  it('ends a list at text that follows a blank line', () => {
    expect(findUIFences('- a\n\ntext\n  ```ui\n  {}\n  ```')).toHaveLength(1);
    expect(findUIFences('- a\n \ntext\n  ```ui\n  {}\n  ```')).toHaveLength(1);
  });

  it('keeps a lazy line after item content inside the list', () => {
    expect(findUIFences('- a\n  b\nlazy\n  ```ui\n  {}\n  ```')).toEqual([]);
  });

  it('starts a new list at a marker even right after text', () => {
    expect(findUIFences('1. a\n- b\n  ```ui\n  {}\n  ```')).toEqual([]);
  });

  it('keeps a lazy continuation line inside the list', () => {
    expect(findUIFences('- a\nlazy\n  ```ui\n  {}\n  ```')).toEqual([]);
  });

  it('ends a quote-less list on a fence line that is not indented enough', () => {
    expect(findUIFences('- a\n ```ui\n {}\n ```')).toHaveLength(1);
  });
});

describe('UI_FENCE_CASES', () => {
  it.each(UI_FENCE_CASES)('draws no more than it finds in $name', ({ rendered, fences }) => {
    expect(rendered).toBeLessThanOrEqual(fences);
  });
});

describe('findUIFences closing fences', () => {
  it.each([
    ['four backticks close a three backtick fence', '```ui\n{}\n````\nx', 13],
    ['four tildes close a three tilde fence', '~~~ui\n{}\n~~~~\nx', 13],
    ['an indent of two closes', '```ui\n{}\n  ```\nx', 14],
    ['an indent of one closes', '```ui\n{}\n ```\nx', 13],
    ['an indent of three closes', '```ui\n{}\n   ```\nx', 15],
    ['trailing spaces are part of the closing line', '```ui\n{}\n```  \nx', 14],
  ])('%s', (_name, markdown, end) => {
    expect(findUIFences(markdown)).toEqual([{ start: 0, end, source: '{}' }]);
  });

  it.each([
    ['an indent of four does not close', '```ui\n{}\n    ```\nx'],
    ['an info string does not close', '```ui\n{}\n```json\nx'],
    ['a shorter fence does not close', '````ui\n{}\n```\nx'],
    ['another character does not close', '```ui\n{}\n~~~\nx'],
    ['text before the fence does not close', '```ui\n{}\nx ```\nx'],
  ])('%s', (_name, markdown) => {
    expect(findUIFences(markdown)).toEqual([{ start: 0, end: Array.from(markdown).length, source: markdown.slice(markdown.indexOf('\n') + 1) }]);
  });
});

describe('findUIFences openings', () => {
  it('opens with four tildes', () => {
    expect(findUIFences('~~~~ui\n{}\n~~~~')).toEqual([{ start: 0, end: 14, source: '{}' }]);
  });

  it('is not opened by a backtick in the info string', () => {
    expect(findUIFences('```ui`\n{}\n```\n```ui\n{}\n```')).toEqual([]);
  });

  it.each([
    ['spaces and tabs on both sides', '``` \t ui \t ', 1],
    ['a no-break space before', '```\u00a0ui', 0],
    ['a no-break space after', '```ui\u00a0', 0],
    ['only spaces', '``` \t ', 0],
  ])('trims only spaces and tabs from the info string: %s', (_name, opening, fences) => {
    expect(findUIFences(`${opening}\n{}\n\`\`\``)).toHaveLength(fences);
  });

  it('takes a tilde info string with a backtick as a fence', () => {
    expect(findUIFences('~~~ui`\n{}\n~~~\n```ui\n{}\n```')).toHaveLength(1);
  });

  it('is not opened by text before the marker', () => {
    expect(findUIFences('x ```ui\n{}\n```\n```ui\n{}\n```')).toEqual([]);
  });
});

describe('snapOutOfFence', () => {
  // "ab\n" is 3 code points; the fence then spans 12 more (the two emoji are 2 points, not 4)
  const markdown = 'ab\n```ui\n😀😀\n```\nzz';
  const [fence] = findUIFences(markdown);
  const { start, end } = { start: 3, end: 15 };

  it('knows the fence', () => {
    expect(fence).toEqual({ start, end, source: '😀😀' });
  });

  it('moves an index inside to the start when snapping before', () => {
    expect(snapOutOfFence(markdown, 10, 'before')).toBe(start);
  });

  it('moves an index inside to the end when snapping after', () => {
    expect(snapOutOfFence(markdown, 10, 'after')).toBe(end);
  });

  it('leaves an index outside the fence alone', () => {
    expect(snapOutOfFence(markdown, 2, 'before')).toBe(2);
    expect(snapOutOfFence(markdown, 18, 'after')).toBe(18);
  });

  it('leaves an index exactly on the start or the end', () => {
    expect(snapOutOfFence(markdown, start, 'before')).toBe(start);
    expect(snapOutOfFence(markdown, start, 'after')).toBe(start);
    expect(snapOutOfFence(markdown, end, 'before')).toBe(end);
    expect(snapOutOfFence(markdown, end, 'after')).toBe(end);
  });

  it('snaps just inside either border', () => {
    expect(snapOutOfFence(markdown, start + 1, 'before')).toBe(start);
    expect(snapOutOfFence(markdown, end - 1, 'after')).toBe(end);
  });

  it('picks the fence the index is in among several', () => {
    const two = '```ui\n1\n```\n```ui\n2\n```';
    expect(snapOutOfFence(two, 16, 'before')).toBe(12);
    expect(snapOutOfFence(two, 16, 'after')).toBe(two.length);
  });

  it('is the identity without fences', () => {
    expect(snapOutOfFence('no fence here', 5, 'after')).toBe(5);
  });
});

describe('findUIFences on long and hostile bodies', () => {
  const MiB = 1024 * 1024;
  const emptyFences = (bytes: number): string => '```ui\n```\n'.repeat(Math.ceil(bytes / 10));

  it('stops after `limit` fences', () => {
    const five = '```ui\n1\n```\n'.repeat(5);
    expect(findUIFences(five, { limit: 2 }).map((fence) => fence.source)).toEqual(['1', '1']);
    expect(findUIFences(five, { limit: 5 })).toHaveLength(5);
    expect(findUIFences(five, { limit: 6 })).toHaveLength(5);
  });

  it('keeps an unclosed fence when it is within the limit', () => {
    expect(findUIFences('```ui\n1\n```\n```ui\n2', { limit: 2 }).map((fence) => fence.source)).toEqual(['1', '2']);
    expect(findUIFences('```ui\n1\n```\n```ui\n2', { limit: 1 }).map((fence) => fence.source)).toEqual(['1']);
  });

  it('scans 1 MiB of empty ui fences in linear time', () => {
    const markdown = emptyFences(MiB);
    const started = performance.now();
    const found = findUIFences(markdown);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(found).toHaveLength(markdown.length / 10);
    expect(found.at(-1)).toEqual({ start: markdown.length - 10, end: markdown.length - 1, source: '' });
  });

  it.each([
    ['spaces', ' '],
    ['tabs', '\t'],
  ])('trims an info string with a long run of %s inside in linear time', (_name, char) => {
    const started = performance.now();
    expect(findUIFences(`\`\`\`ui${char.repeat(100_000)}x\n{}\n\`\`\``)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(3000);
  });

  it('scans 1 MiB of html-looking lines in linear time', () => {
    const markdown = `<a${' b=c'.repeat(MiB / 4)}\n${'<div>\n```\n\n'.repeat(MiB / 12)}${'- a\n> b\n'.repeat(MiB / 8)}\`\`\`ui\n{}\n\`\`\``;
    const started = performance.now();
    const found = findUIFences(markdown);
    expect(performance.now() - started).toBeLessThan(3000);
    expect(found).toHaveLength(1);
  });

  it('counts code points across astral characters, lone surrogates and every line break', () => {
    const markdown = '😀😀\r\n```ui\r\n😀\r\n```\r\n😀\n~~~ui\n\uD800x\n~~~\nz\r```ui\r😀😀\r```😀';
    const points = Array.from(markdown);
    const found = findUIFences(markdown);
    expect(found.map(({ start, end }) => points.slice(start, end).join(''))).toEqual(['```ui\r\n😀\r\n```', '~~~ui\n\uD800x\n~~~', '```ui\r😀😀\r```😀']);
    expect(found.map((fence) => fence.source)).toEqual(['😀', '\uD800x', '😀😀\r```😀']);
  });
});
