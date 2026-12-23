import { compactMemoryBody } from '@bot-2ch/domain/compact-memory-body';
import type { ValidationError } from '@bot-2ch/domain/errors';
import { checkUIFences } from '@bot-2ch/domain/ui-spec/validate';
import { ok } from 'neverthrow';
import type { Result } from 'neverthrow';
import type { BodyRewrite } from '../../repositories/body-rewrite-sql';
import { textColumnsOf } from './content';

export type InlinePost = { readonly seq: number; readonly body: string };

/** The rewrite of an old memory post, or null when it has nothing to remove. */
export const compactMemoryPost = ({ seq, body }: InlinePost): Result<BodyRewrite | null, ValidationError> => {
  const compacted = compactMemoryBody(body);
  if (compacted === body) return ok(null);
  return checkUIFences(compacted).map((fences) => ({ seq, body: compacted, ...textColumnsOf(compacted, fences) }));
};
