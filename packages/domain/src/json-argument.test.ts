import { describe, expect, it } from 'vitest';
import { readJSONArgument } from './json-argument';

describe('readJSONArgument', () => {
  it.each([
    ['passes an object through', { a: 1 }, { a: 1 }],
    ['reads an object sent as a string of JSON', '{"a":1}', { a: 1 }],
    ['answers null for a string that is not JSON', 'look', null],
    ['leaves a missing argument missing', undefined, undefined],
  ])('%s', (_name, input, expected) => {
    expect(readJSONArgument(input)).toEqual(expected);
  });
});
