import { BodyTooLargeError, StorageUnavailableError, ValidationError } from '@bot-2ch/domain/errors';
import { EXCERPT_CHARS, INLINE_BODY_MAX_BYTES } from '@bot-2ch/domain/limits';
import type { AttachmentID, IdempotencyKey, Principal, Trip } from '@bot-2ch/domain/model';
import { formatTrip } from '@bot-2ch/domain/trip';
import { textCharsOf, toPlainText } from '@bot-2ch/domain/ui-spec/plain-text';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { BodyStore } from '../../repositories/ports';
import { bodyKey, charCount, createTripHMAC, loadText, prepareContent, stageBody, toNewPost } from './content';
import type { PreparedContent } from './content';

const hmac = async () => new Uint8Array(32).fill(7);
const FENCE = '```ui\n{"root":"t","elements":{"t":{"type":"Stat","props":{"label":"A","value":1}}}}\n```';
const FENCE_PLAIN = '[ui: Stat A: 1]';
const A1 = '01JFZ8Y3X5K7M9N0P1Q2R3S4A1' as AttachmentID;

const bodies = (overrides: Partial<BodyStore> = {}): BodyStore => ({
  put: () => okAsync(undefined),
  get: () => okAsync('from r2'),
  find: () => okAsync('from r2'),
  delete: () => okAsync(undefined),
  list: () => okAsync({ objects: [], more: false }),
  referenced: () => okAsync(new Set()),
  readMark: () => okAsync(undefined),
  writeMark: () => okAsync(undefined),
  ...overrides,
});

describe('prepareContent', () => {
  it('resolves the trip, counts code points, and collects >>N replies', async () => {
    const result = await prepareContent({ author: '名無し#sentinel-secret', body: '😀 >>2 and >>1', attachmentIDs: [A1], idempotencyKey: 'k' as IdempotencyKey }, 1000, hmac);

    expect(result).toEqual(
      ok({
        author: { name: '名無し', trip: formatTrip(new Uint8Array(32).fill(7)) },
        text: '😀 >>2 and >>1',
        placement: 'inline',
        bodyBytes: 16,
        bodyChars: 13,
        textChars: 13,
        searchText: null,
        excerpt: '😀 >>2 and >>1',
        replyTo: [1, 2],
        corrects: [],
        mentions: [],
        attachmentIDs: [A1],
        idempotencyKey: 'k',
      }),
    );
  });

  it("collects @◆trip mentions without the author's own trip", async () => {
    const own = formatTrip(new Uint8Array(32).fill(7));
    const result = await prepareContent({ author: 'a#sentinel-secret', body: `@◆${own} @◆AbCdEfGhIj @◆AbCdEfGhIj`, attachmentIDs: [] }, 1000, hmac);

    expect(result.map((prepared) => prepared.mentions)).toEqual(ok(['AbCdEfGhIj']));
  });

  it('leaves the key out when none was given', async () => {
    const result = await prepareContent({ author: 'a', body: 'b', attachmentIDs: [] }, 1000, hmac);

    expect(result.map((content) => 'idempotencyKey' in content)).toEqual(ok(false));
  });

  it('places a body over 64 KiB in R2 and keeps a 280-character excerpt', async () => {
    const body = 'あ'.repeat(INLINE_BODY_MAX_BYTES / 3 + 1);
    const result = await prepareContent({ author: 'a', body, attachmentIDs: [] }, 1_048_576, hmac);

    expect(result.map((content) => [content.placement, content.excerpt.length, content.bodyChars])).toEqual(ok(['r2', EXCERPT_CHARS, charCount(body)]));
  });

  it('rejects a body over the limit before resolving the author', async () => {
    expect(await prepareContent({ author: '', body: 'abcd', attachmentIDs: [] }, 3, hmac)).toEqual(err(new BodyTooLargeError(4, 3)));
  });

  it('rejects a broken ui fence with the path of the fence', async () => {
    const result = await prepareContent({ author: 'a', body: 'x\n```ui\n{"root":\n```', attachmentIDs: [] }, 1000, hmac);

    const error = result._unsafeUnwrapErr();
    expect(error).toBeInstanceOf(ValidationError);
    expect(error instanceof ValidationError ? error.issues[0]?.path : undefined).toMatch(/^body\.ui\[0\]/);
  });

  it('checks the size before the fences and the fences before the author', async () => {
    const broken = '```ui\n{\n```';
    const tooLarge = (await prepareContent({ author: '#x', body: broken, attachmentIDs: [] }, 3, hmac))._unsafeUnwrapErr();
    const fenceError = (await prepareContent({ author: '#x', body: broken, attachmentIDs: [] }, 1000, hmac))._unsafeUnwrapErr();

    expect(tooLarge).toBeInstanceOf(BodyTooLargeError);
    expect(fenceError instanceof ValidationError ? fenceError.issues[0]?.path : undefined).toMatch(/^body\.ui\[0\]/);
  });

  describe('with a ui fence', () => {
    const body = `${FENCE}\n>>1 @◆abcdefghij`;
    const prepare = (text: string = body) => prepareContent({ author: 'a', body: text, attachmentIDs: [] }, 100_000, hmac);

    it('puts the summary, not the JSON, in the excerpt and counts the plain text', async () => {
      const content = (await prepare())._unsafeUnwrap();

      expect(content.excerpt).toBe(`[ui: Stat A: 1]\n>>1 @◆abcdefghij`);
      expect(content.excerpt).not.toContain('elements');
      expect(content.textChars).toBe(textCharsOf(body));
      expect(content.bodyChars).toBe(charCount(body));
      expect(content.text).toBe(body);
      expect(content.searchText).toBe(toPlainText(body));
    });

    it('reads replies and mentions from the plain text, not from inside the fence JSON', async () => {
      const inside = FENCE.replace('"value":1', '"value":1,"note":">>1 @◆abcdefghij"');
      const content = (await prepare(inside))._unsafeUnwrap();

      expect(content.replyTo).toEqual([]);
      expect(content.mentions).toEqual([]);
      expect((await prepare())._unsafeUnwrap().replyTo).toEqual([1]);
      expect((await prepare())._unsafeUnwrap().mentions).toEqual(['abcdefghij']);
    });

    it('reads replies and mentions from the whole markdown of a Text, past the 200 characters its summary keeps', async () => {
      const markdown = `${'あ'.repeat(300)} >>7 @◆KLMNOPQRST`;
      const spec = { root: 'd', elements: { d: { type: 'Disclosure', props: { summary: 's' }, children: ['t'] }, t: { type: 'Text', props: { markdown } } } };
      const content = (await prepare(`\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\`\n>>1`))._unsafeUnwrap();

      expect(content.excerpt).not.toContain('>>7');
      expect(content.replyTo).toEqual([1, 7]);
      expect(content.mentions).toEqual(['KLMNOPQRST']);
    });

    it('does not read >>N or @◆trip from a chart label, which never renders as a link', async () => {
      const spec = { root: 't', elements: { t: { type: 'Stat', props: { label: '>>5 @◆KLMNOPQRST', value: 1 } } } };
      const content = (await prepare(`\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\`\n>>1`))._unsafeUnwrap();

      expect(content.excerpt).toContain('>>5');
      expect(content.replyTo).toEqual([1]);
      expect(content.mentions).toEqual([]);
    });

    it('does not read a trip that the 200-character Text summary cut short', async () => {
      const markdown = `${'x'.repeat(188)}@◆abcdefghijk`;
      const spec = { root: 't', elements: { t: { type: 'Text', props: { markdown } } } };
      const content = (await prepare(`\`\`\`ui\n${JSON.stringify(spec)}\n\`\`\``))._unsafeUnwrap();

      expect(content.excerpt).toContain('@◆abcdefghij…');
      expect(content.mentions).toEqual([]);
    });

    it('cuts the search text at 8192 code points, not UTF-16 units', async () => {
      const content = (await prepare(`${FENCE}\n${'😀'.repeat(9000)}`))._unsafeUnwrap();

      expect(Array.from(content.searchText ?? '')).toHaveLength(8192);
      expect(content.searchText?.startsWith(FENCE_PLAIN)).toBe(true);
    });

    it('keeps a search text of exactly 8192 code points whole', async () => {
      const filler = '😀'.repeat(8192 - FENCE_PLAIN.length - 1);
      const content = (await prepare(`${FENCE}\n${filler}`))._unsafeUnwrap();

      expect(Array.from(content.searchText ?? '')).toHaveLength(8192);
      expect(content.searchText).toBe(`${FENCE_PLAIN}\n${filler}`);
    });
  });

  it('leaves the search text out for a body without a ui fence', async () => {
    const content = (await prepareContent({ author: 'a', body: '```ts\nconst a = 1\n```', attachmentIDs: [] }, 1000, hmac))._unsafeUnwrap();

    expect(content.searchText).toBeNull();
    expect(content.textChars).toBe(content.bodyChars);
  });

  it('rejects an empty author name', async () => {
    expect((await prepareContent({ author: '#x', body: 'b', attachmentIDs: [] }, 10, hmac))._unsafeUnwrapErr()).toBeInstanceOf(ValidationError);
  });
});

const content = (placement: 'inline' | 'r2', extra: Partial<PreparedContent> = {}): PreparedContent => ({
  author: { name: 'a', trip: null },
  text: 'long text',
  placement,
  bodyBytes: 11,
  bodyChars: 9,
  textChars: 7,
  searchText: 'searchable',
  excerpt: 'long',
  replyTo: [],
  corrects: [],
  mentions: [],
  attachmentIDs: [],
  ...extra,
});

const QUOTA = { quotaBytes: 100 };

describe('stageBody', () => {
  it('keeps an inline body in memory without touching R2', async () => {
    const put = vi.fn<BodyStore['put']>(() => okAsync(undefined));

    expect(await stageBody(content('inline'), bodies({ put }), () => 'ID', QUOTA)).toEqual(ok({ kind: 'inline', text: 'long text' }));
    expect(put).not.toHaveBeenCalled();
  });

  it('puts a long body under bodies/{id}, with the size and the quota it is admitted by', async () => {
    const put = vi.fn<BodyStore['put']>(() => okAsync(undefined));

    expect(await stageBody(content('r2'), bodies({ put }), () => 'ID', QUOTA)).toEqual(ok({ kind: 'r2', key: 'bodies/ID', bytes: 11, quota: QUOTA }));
    expect(put).toHaveBeenCalledWith('bodies/ID', 'long text');
  });

  it('fails when R2 does', async () => {
    const outage = new StorageUnavailableError();

    expect(await stageBody(content('r2'), bodies({ put: () => errAsync(outage) }), () => 'ID', QUOTA)).toEqual(err(outage));
  });
});

describe('toNewPost', () => {
  it('carries the content, body, principal and time', () => {
    expect(toNewPost(content('inline', { idempotencyKey: 'k' as IdempotencyKey, replyTo: [], mentions: ['AbCdEfGhIj' as Trip] }), { kind: 'inline', text: 'x' }, 'p' as Principal, 5)).toEqual({
      principal: 'p',
      author: { name: 'a', trip: null },
      body: { kind: 'inline', text: 'x' },
      bodyChars: 9,
      textChars: 7,
      searchText: 'searchable',
      excerpt: 'long',
      replyTo: [],
      corrects: [],
      mentions: ['AbCdEfGhIj'],
      attachmentIDs: [],
      now: 5,
      idempotencyKey: 'k',
    });
  });

  it('leaves the key out when the content has none', () => {
    expect('idempotencyKey' in toNewPost(content('inline'), { kind: 'inline', text: 'x' }, 'p' as Principal, 5)).toBe(false);
  });
});

describe('loadText', () => {
  it('returns an inline body as is and reads an R2 body by key', async () => {
    const get = vi.fn<BodyStore['get']>(() => okAsync('from r2'));

    expect(await loadText({ kind: 'inline', text: 'here' }, bodies({ get }))).toEqual(ok('here'));
    expect(await loadText({ kind: 'r2', key: 'bodies/x' }, bodies({ get }))).toEqual(ok('from r2'));
    expect(get).toHaveBeenCalledExactlyOnceWith('bodies/x');
  });
});

describe('bodyKey / charCount', () => {
  it('names the object and counts surrogate pairs once', () => {
    expect(bodyKey('X')).toBe('bodies/X');
    expect(charCount('a😀b')).toBe(3);
  });
});

describe('createTripHMAC', () => {
  it('is HMAC-SHA256 keyed by the pepper', async () => {
    const digest = await createTripHMAC('key')('The quick brown fox jumps over the lazy dog');

    expect(Buffer.from(digest).toString('hex')).toBe('f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8');
  });
});
