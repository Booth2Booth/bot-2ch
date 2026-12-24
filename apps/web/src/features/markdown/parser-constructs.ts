import type { Construct, ConstructRecord, Extension, FullNormalizedExtension, ParseContext } from 'micromark-util-types';

export type Replacements = ReadonlyMap<string | undefined, (construct: Construct) => Construct>;

/** Each construct that `replacements` names, replaced. The parser holds a list for each character. */
export const replaceNamed = (record: ConstructRecord, replacements: Replacements, first: readonly Construct[] = []): ConstructRecord =>
  Object.fromEntries(
    Object.entries(record as Readonly<Record<string, readonly Construct[]>>).map(([code, constructs]) => [
      code,
      [...first, ...constructs.map((construct) => replacements.get(construct.name)?.(construct) ?? construct)],
    ]),
  );

/** An extension only adds constructs, so this one changes the parser's own, once, at the first line of a document. */
export const changingConstructs = (change: (constructs: FullNormalizedExtension) => Partial<FullNormalizedExtension>): Extension => {
  const changed = new WeakSet<ParseContext>();
  return {
    document: {
      null: {
        tokenize(_effects, _ok, nok) {
          const { parser } = this;
          if (!changed.has(parser)) Object.assign(parser.constructs, change(parser.constructs));
          changed.add(parser);
          return nok;
        },
      },
    },
  };
};
