import type { Construct, FullNormalizedExtension, ParseContext, State, TokenizeContext } from 'micromark-util-types';
import { describe, expect, it, vi } from 'vitest';
import { changingConstructs, replaceNamed } from './parser-constructs';

const NOK: State = () => undefined;
const construct = (name?: string): Construct => ({ ...(name === undefined ? {} : { name }), tokenize: () => NOK });

describe('replaceNamed', () => {
  it('replaces by name, keeps the others and their order, and puts the first ones first', () => {
    const [a, b, unnamed, other, first] = [construct('a'), construct('b'), construct(), construct('other'), construct('first')];
    const replacements = new Map([['a', () => other]]);

    expect(replaceNamed({ 91: [b, a, unnamed], null: [b] }, replacements, [first])).toEqual({ 91: [first, b, other, unnamed], null: [first, b] });
    expect(replaceNamed({ 91: [a] }, replacements)).toEqual({ 91: [other] });
  });
});

describe('changingConstructs', () => {
  it('changes the constructs of each parser once, and takes nothing', () => {
    const change = vi.fn<(constructs: FullNormalizedExtension) => Partial<FullNormalizedExtension>>(() => ({ string: { 1: [] } }));
    const [changing] = [changingConstructs(change).document?.null ?? []].flat();
    const contextOf = () => ({ parser: { constructs: { text: { 2: [] }, string: {} } } as unknown as ParseContext }) as TokenizeContext;
    const [one, two] = [contextOf(), contextOf()];
    const states = [one, one, two].map((context) => changing?.tokenize.call(context, undefined as never, () => undefined, NOK));

    expect(states).toEqual([NOK, NOK, NOK]);
    expect(change.mock.calls).toEqual([[one.parser.constructs], [two.parser.constructs]]);
    expect(one.parser.constructs).toEqual({ text: { 2: [] }, string: { 1: [] } });
  });
});
