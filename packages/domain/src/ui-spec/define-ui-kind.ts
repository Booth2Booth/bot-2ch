import type { z } from 'zod';

import type { UIElement, UISpec } from './ui-spec';

export type UIKind<T extends string, P extends z.ZodType> = {
  readonly type: T;
  readonly props: P;
  readonly description: string;
  readonly acceptsChildren: boolean;
  /** Counts toward UI_LIMITS.layoutDepth. Group and Disclosure came before the limit, so posts may nest them deeper. */
  readonly countsAsLayout?: true;
  /** What is wrong with this many children (1 or more) for these props, if anything. */
  childrenIssue?(props: z.output<P>, count: number): string | undefined;
  /** How many values it draws, toward UI_LIMITS.drawnValuesPerPost. Line, Bar and Timeline came before the limit, so stored posts may be over it. */
  drawnValues?(this: void, props: z.output<P>): number;
  summarize(props: z.output<P>, children: readonly string[]): string;
  /** Markdown this element draws: it counts toward UI_LIMITS.textCharsPerSpec, and its `>>N` / `@◆trip` are links. */
  markdownOf(props: z.output<P>): string;
  readonly example: UISpec;
};

export const defineUIKind = <const T extends string, P extends z.ZodType>(kind: UIKind<T, P>): UIKind<T, P> => kind;

/** An element of a kind's example, its props type-checked against that kind's schema. */
export const exampleElement = <P extends z.ZodType>(_schema: P, type: string, props: z.input<P>, children?: readonly string[]): UIElement =>
  children === undefined ? { type, props } : { type, props, children };
