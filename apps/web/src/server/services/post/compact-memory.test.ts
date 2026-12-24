import { ValidationError } from '@bot-2ch/domain/errors';
import { ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { compactMemoryPost } from './compact-memory';

const FOOTER = '<sub>session 34567890 · claude-code · opus</sub>';
const WORK =
  '```ui\n{"root":"work","elements":{"work":{"type":"Disclosure","props":{"summary":"実行 1 件"},"children":["commands"]},"commands":{"type":"Text","props":{"markdown":"**実行**: `ls`"}}}}\n```';
const STAT = '```ui\n{"root":"t","elements":{"t":{"type":"Stat","props":{"label":"A","value":1}}}}\n```';

describe('compactMemoryPost', () => {
  it('derives every text column from the shorter body, with no search text once no fence is left', () => {
    const body = `**結果**: 😀\n\n${FOOTER}`;
    const chars = Array.from(body).length;
    expect(compactMemoryPost({ seq: 7, body: `**結果**: 😀\n\n${WORK}\n\n${FOOTER}` })).toEqual(ok({ seq: 7, body, bodyChars: chars, textChars: chars, searchText: null, excerpt: body }));
  });

  it('keeps the search text of a post whose answer has a ui fence of its own', () => {
    const plain = `**結果**: x\n\n[ui: Stat A: 1]\n\n${FOOTER}`;
    expect(compactMemoryPost({ seq: 7, body: `**結果**: x\n\n${STAT}\n\n${WORK}\n\n${FOOTER}` }).map((rewrite) => rewrite?.searchText)).toEqual(ok(plain));
  });

  it('is null for a post with nothing to remove', () => {
    expect(compactMemoryPost({ seq: 7, body: `**結果**: x\n\n${FOOTER}` })).toEqual(ok(null));
  });

  it('fails for a post whose own ui fence the board no longer accepts', () => {
    const broken = '```ui\n{"root":"t","elements":{}}\n```';
    expect(compactMemoryPost({ seq: 7, body: `**結果**: x\n\n${broken}\n\n${WORK}\n\n${FOOTER}` })._unsafeUnwrapErr()).toBeInstanceOf(ValidationError);
  });
});
