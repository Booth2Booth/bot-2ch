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

  it('runs an unclosed fence to the end of the text', () => {
    expect(findUIFences('a\n```ui\n{}\n')).toEqual([{ start: 2, end: 11, source: '{}\n' }]);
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

  it('keeps a lazy continuation line inside the list', () => {
    expect(findUIFences('- a\nlazy\n  ```ui\n  {}\n  ```')).toEqual([]);
  });

  it('ends a quote-less list on a fence line that is not indented enough', () => {
    expect(findUIFences('- a\n ```ui\n {}\n ```')).toHaveLength(1);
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
