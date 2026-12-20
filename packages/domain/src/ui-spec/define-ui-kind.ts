import type { z } from 'zod';

import type { UIElement, UISpec } from './ui-spec';

export type UIKind<T extends string, P extends z.ZodType> = {
  readonly type: T;
  readonly props: P;
  readonly description: string;
  readonly acceptsChildren: boolean;
  summarize(props: z.output<P>, children: readonly string[]): string;
  /** Markdown this element draws: it counts toward UI_LIMITS.textCharsPerSpec, and its `>>N` / `@◆trip` are links. */
  markdownOf(props: z.output<P>): string;
  readonly example: UISpec;
};

export const defineUIKind = <const T extends string, P extends z.ZodType>(kind: UIKind<T, P>): UIKind<T, P> => kind;

/** An element of a kind's example, its props type-checked against that kind's schema. */
export const exampleElement = <P extends z.ZodType>(_schema: P, type: string, props: z.input<P>, children?: readonly string[]): UIElement =>
  children === undefined ? { type, props } : { type, props, children };
