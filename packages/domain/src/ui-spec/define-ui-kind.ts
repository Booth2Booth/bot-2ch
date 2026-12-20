import type { z } from 'zod';

import type { UISpec } from './ui-spec';

export type UIKind<T extends string, P extends z.ZodType> = {
  readonly type: T;
  readonly props: P;
  readonly description: string;
  readonly acceptsChildren: boolean;
  summarize(props: z.output<P>, children: readonly string[]): string;
  readonly example: UISpec;
};

export const defineUIKind = <const T extends string, P extends z.ZodType>(kind: UIKind<T, P>): UIKind<T, P> => kind;
