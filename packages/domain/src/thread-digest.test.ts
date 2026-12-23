import { err, ok } from 'neverthrow';
import { describe, expect, it } from 'vitest';
import { ValidationError } from './errors';
import type { PostNo } from './model';
import { capDeleted, checkDigestBody, decideDigestWrite, deleteThreadDigestInput, linkedNos, MAX_DIGEST_CHARS, readThreadDigestInput, writeThreadDigestInput } from './thread-digest';
import type { DigestHead } from './thread-digest';
import { checkUIFences } from './ui-spec/validate';

const no = (n: number) => n as PostNo;
const THREAD = '01JFZ8Y3X5K7M9N0P1Q2R3S4TA';
const WRITE = { thread_id: THREAD, author: 'bot#sentinel-secret', body: 'done >>1', covers_to_no: 3, replaces_version: 0 };
const VALID_FENCE = '```ui\n{"root":"c","elements":{"c":{"type":"Stat","props":{"label":"a","value":1}}}}\n```\n>>1';
const refused = (path: string, message: string) => err(new ValidationError([{ path, message }]));

describe('writeThreadDigestInput', () => {
  it('takes the first digest and a body of the longest length', () => {
    expect(writeThreadDigestInput.parse(WRITE)).toEqual(WRITE);
    expect(writeThreadDigestInput.safeParse({ ...WRITE, body: 'x'.repeat(MAX_DIGEST_CHARS) }).success).toBe(true);
  });

  it.each([
    [{ body: 'x'.repeat(MAX_DIGEST_CHARS + 1) }, 'body'],
    [{ body: '' }, 'body'],
    [{ covers_to_no: 0 }, 'covers_to_no'],
    [{ covers_to_no: 1001 }, 'covers_to_no'],
    [{ replaces_version: -1 }, 'replaces_version'],
    [{ replaces_version: 1.5 }, 'replaces_version'],
    [{ replaces_version: undefined }, 'replaces_version'],
  ])('refuses %j', (fields, path) => {
    expect(writeThreadDigestInput.safeParse({ ...WRITE, ...fields }).error?.issues.map((issue) => issue.path)).toEqual([[path]]);
  });
});

describe('the other inputs', () => {
  it('reads the current version, or one from 1', () => {
    expect(readThreadDigestInput.parse({ thread_id: THREAD })).toEqual({ thread_id: THREAD });
    expect(readThreadDigestInput.parse({ thread_id: THREAD, version: 1 })).toEqual({ thread_id: THREAD, version: 1 });
    expect(readThreadDigestInput.safeParse({ thread_id: THREAD, version: 0 }).success).toBe(false);
  });

  it('removes one version or all of them, never by omission', () => {
    const reason = 'spam';
    expect(deleteThreadDigestInput.safeParse({ thread_id: THREAD, version: 2, reason }).success).toBe(true);
    expect(deleteThreadDigestInput.safeParse({ thread_id: THREAD, version: 'all', reason }).success).toBe(true);
    expect(deleteThreadDigestInput.safeParse({ thread_id: THREAD, reason }).success).toBe(false);
    expect(deleteThreadDigestInput.safeParse({ thread_id: THREAD, version: 0, reason }).success).toBe(false);
  });
});

describe('linkedNos', () => {
  it('lists each number once, ascending, also those no post can have', () => {
    expect(linkedNos('>>12 then ＞＞3, >>12, >>0 and >>1001')).toEqual([0, 3, 12, 1001]);
    expect(linkedNos('nothing')).toEqual([]);
  });
});

describe('checkDigestBody', () => {
  it('tests a fence the board accepts', () => {
    expect(checkUIFences(VALID_FENCE).map((fences) => fences.length)).toEqual(ok(1));
  });

  it('answers the linked posts, up to the last covered one', () => {
    expect(checkDigestBody('a >>3 b >>1', no(3))).toEqual(ok([1, 3]));
  });

  it('refuses a digest that links nothing', () => {
    expect(checkDigestBody('a summary', no(3))).toEqual(refused('body', 'link at least one source post as >>N, so that a reader can check it'));
  });

  it('names every link outside the covered range', () => {
    expect(checkDigestBody('>>0 >>2 >>4 >>1001', no(3))).toEqual(refused('body', '>>0, >>4, >>1001: every linked post must lie within 1 to covers_to_no (3)'));
  });

  it.each([VALID_FENCE, '```ui\nnot json\n```\n>>1'])('refuses a ui fence: %j', (body) => {
    expect(checkDigestBody(body, no(1))).toEqual(refused('body', 'a digest is plain Markdown: leave ```ui blocks out'));
  });
});

describe('decideDigestWrite', () => {
  const head = (fields: Partial<DigestHead> = {}): DigestHead => ({ currentVersion: 2, known: null, missing: [], deleted: [], ...fields });
  const wanted = { replaces: 2, coversTo: no(5), postCount: 5 };

  it('writes over the current version', () => {
    expect(decideDigestWrite(head(), wanted)).toEqual({ kind: 'write' });
  });

  it('answers a resent request with its version, even after someone rewrote it', () => {
    expect(decideDigestWrite(head({ currentVersion: 4, known: { version: 3, removed: false } }), wanted)).toEqual({ kind: 'duplicate', version: 3 });
  });

  it('does not bring back what an administrator removed', () => {
    expect(decideDigestWrite(head({ known: { version: 3, removed: true } }), wanted)).toEqual({ kind: 'removed', version: 3 });
  });

  it.each([1, 3])('refuses a write over version %i when 2 is current', (replaces) => {
    expect(decideDigestWrite(head(), { ...wanted, replaces })).toEqual({ kind: 'conflict', currentVersion: 2 });
  });

  it('refuses to cover posts that do not exist and links to deleted ones, together', () => {
    expect(decideDigestWrite(head({ missing: [no(3), no(4)] }), { ...wanted, postCount: 4 })).toEqual({
      kind: 'invalid',
      issues: [
        { path: 'covers_to_no', message: 'the thread has 4 posts' },
        { path: 'body', message: '>>3, >>4: deleted or missing posts cannot be a source' },
      ],
    });
  });

  it('refuses either alone', () => {
    expect(decideDigestWrite(head(), { ...wanted, postCount: 4 })).toEqual({ kind: 'invalid', issues: [{ path: 'covers_to_no', message: 'the thread has 4 posts' }] });
    expect(decideDigestWrite(head({ missing: [no(3)] }), wanted)).toEqual({ kind: 'invalid', issues: [{ path: 'body', message: '>>3: deleted or missing posts cannot be a source' }] });
  });
});

describe('capDeleted', () => {
  const upTo = (count: number) => Array.from({ length: count }, (_, i) => (i + 1) as PostNo);

  it.each([
    [0, 0, 0],
    [20, 20, 0],
    [21, 20, 1],
    [999, 20, 979],
  ])('of %i shows %i and counts %i more', (count, shown, omitted) => {
    expect(capDeleted(upTo(count))).toEqual({ deletedNos: upTo(shown), deletedOmitted: omitted });
  });
});
