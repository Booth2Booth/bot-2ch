import type { AttachmentID, BoardSlug, Principal } from '@bot-2ch/domain/model';
import { ascii, DQT, EOI, join, latin1, MARK, segment, SOI } from '@bot-2ch/domain/public-image/image.fixture';
import { box, freed, FTYP, mvhd, recording, secrets, videoTrack } from '@bot-2ch/domain/public-video/video.fixture';
import { env } from 'cloudflare:workers';
import { okAsync } from 'neverthrow';
import { beforeEach, describe, expect, it } from 'vitest';
import { fakeExecutionContext } from '../../src/server/env.fixture';
import { createAttachmentRepository } from '../../src/server/repositories/attachments';
import { createDB } from '../../src/server/repositories/d1';
import { createFileStore } from '../../src/server/repositories/files';
import type { ObjectSpan } from '../../src/server/repositories/ports';
import type { RealtimeService } from '../../src/server/services/types';
import { createShareApp } from '../../src/server/share-app';
import { makeWriteServices } from '../../src/server/write-services';
import { resetDB } from './seed';

// The files of the share host in workerd: two reads of R2, piped through a FixedLengthStream.

const ALICE = 'alice@example.com' as Principal;
const FILE = '01JFZ8Y3X5K7M9N0P1Q2R3S4F1' as AttachmentID;
const DIGEST = 'd1ge5t0f7hest0redf11e';
const TAG = `"${FILE}-public-2"`;

const realtime: RealtimeService = { notify: () => okAsync(undefined), connect: () => okAsync(new Response(null)) };
const shareEnv = {
  ...env,
  ENVIRONMENT: 'production',
  SHARE_HOST: 'share.example.test',
  TRIP_PEPPER: 'test-pepper',
  ADMIN_PRINCIPALS: '',
  MAX_BODY_BYTES: '',
  MAX_IMAGE_BYTES: '',
  MAX_ATTACHMENT_BYTES: '',
  ATTACHMENT_DENYLIST: '',
  RATE_LIMITER: { limit: async () => ({ success: true }) },
  SHARE_RATE_LIMITER: { limit: async () => ({ success: true }) },
} as Env;

const app = createShareApp((bindings, ctx) => ({ ...makeWriteServices(bindings, ctx, realtime), realtime }), { print: () => undefined, renderPage: () => new Response('page') });

const get = async (url: string, headers: Record<string, string> = {}) => app.fetch(new Request(url, { headers }), shareEnv, fakeExecutionContext());

/** Stores the file, attaches it to the only post of a published thread, and returns the URLs of the share. */
const publish = async (bytes: Uint8Array, filename: string, mime: string) => {
  await env.FILES.put(`files/${FILE}`, bytes);
  const attachment = {
    id: FILE,
    kind: 'file' as const,
    filename,
    mime,
    bytes: bytes.length,
    sha256: DIGEST,
    createdAt: Date.now(),
    retainUntil: null,
    masked: false,
    state: { kind: 'pending' as const, expiresAt: Date.now() + 60_000 },
  };
  await createAttachmentRepository(createDB(env.DB)).insert({ attachment, r2Key: `files/${FILE}`, uploadedBy: ALICE }, { quotaBytes: Number.MAX_SAFE_INTEGER });
  const services = { ...makeWriteServices(shareEnv, fakeExecutionContext(), realtime), realtime };
  await services.board.create(ALICE, { slug: 'news' as BoardSlug, title: 'News', description: '' });
  const { thread } = (await services.thread.create(ALICE, { board: 'news' as BoardSlug, title: 'スレ', author: '名無し', body: '本文', attachmentIDs: [FILE] }))._unsafeUnwrap().value;
  const { url } = (await services.share.publish(thread.id, ALICE))._unsafeUnwrap();
  return { url, file: `${url}/files/${FILE}` };
};

const bodyOf = async (res: Response) => new Uint8Array(await res.arrayBuffer());

/** Comparing megabytes with toEqual takes minutes. */
const isSame = (left: Uint8Array, right: Uint8Array): boolean => left.length === right.length && left.every((byte, index) => byte === right[index]);

const PLACE = box('udta', ascii('SENTINEL-PLACE'));
const PICTURES = Uint8Array.from({ length: 5 * 1024 * 1024 }, (_, index) => (index * 7 + (index >> 8)) % 251);
/** A movie as a recorder writes it: planted text, a long mdat of which one track plays all but the end, the index, more text. */
const movieOf = (clean: { readonly clean: boolean }) => {
  const before = join(FTYP, secrets(clean));
  const mdat = box('mdat', PICTURES, clean.clean ? new Uint8Array(MARK.length) : ascii(MARK));
  return join(before, mdat, box('moov', mvhd(0, clean), videoTrack({ offsets: [before.length + 8] }, PICTURES.length, clean), secrets(clean)), clean.clean ? freed(PLACE) : PLACE);
};
const STORED = movieOf({ clean: false });
const SERVED = movieOf({ clean: true });

beforeEach(async () => {
  await resetDB();
});

describe('a movie on the share host (real R2)', () => {
  it('is sent whole at its stored length, without what was planted in it', async () => {
    const { file } = await publish(STORED, 'a.mp4', 'video/mp4');
    const res = await get(file);
    const body = await bodyOf(res);

    expect([res.status, res.headers.get('content-length'), res.headers.get('accept-ranges'), res.headers.get('etag')]).toEqual([200, String(STORED.length), 'bytes', TAG]);
    expect(isSame(body, SERVED)).toBe(true);
    expect(latin1(STORED)).toContain('SENTINEL');
    expect(latin1(body)).not.toContain('SENTINEL');
  });

  it('answers every range with that slice of the whole', async () => {
    const { file } = await publish(STORED, 'a.mp4', 'video/mp4');
    const size = STORED.length;
    const starts = [0, 1, 40, 200, 777, 1500, 2600, 4096, 1_048_575, size - PLACE.length - 3, size - PLACE.length + 5, size - 1];
    for (const start of starts) {
      for (const length of [1, 90, 5000, 2_500_000]) {
        const end = Math.min(start + length, size);
        const res = await get(file, { range: `bytes=${start}-${end - 1}` });
        expect([res.status, res.headers.get('content-length'), res.headers.get('content-range'), res.headers.get('etag')]).toEqual([
          206,
          String(end - start),
          `bytes ${start}-${end - 1}/${size}`,
          TAG,
        ]);
        expect(isSame(await bodyOf(res), SERVED.subarray(start, end)), `${start}+${length}`).toBe(true);
      }
    }
  });

  it('continues a download only of what this host sent, never of an answer with the digest as its tag', async () => {
    const { file } = await publish(STORED, 'a.mp4', 'video/mp4');
    const statusFor = async (ifRange: string) => {
      const res = await get(file, { range: 'bytes=5-9', 'if-range': ifRange });
      return [res.status, (await bodyOf(res)).length];
    };

    expect(await statusFor(TAG)).toEqual([206, 5]);
    expect(await statusFor(`"${DIGEST}"`)).toEqual([200, STORED.length]);
    expect((await get(file, { 'if-none-match': `"${DIGEST}"` })).status).toBe(200);
  });

  it('refuses a range past the end, and is a miss when the movie cannot be read', async () => {
    const { file } = await publish(STORED, 'a.mp4', 'video/mp4');
    const past = await get(file, { range: `bytes=${STORED.length}-` });
    expect([past.status, past.headers.get('content-range')]).toEqual([416, `bytes */${STORED.length}`]);

    await env.DB.prepare('UPDATE attachments SET bytes = bytes - 1 WHERE id = ?').bind(FILE).run();
    const cut = await get(file);
    expect([cut.status, await cut.json()]).toEqual([404, { error: 'NOT_FOUND' }]);
    // The page asks with HEAD whether a video that does not play is one that is not sent.
    const asked = await app.fetch(new Request(file, { method: 'HEAD' }), shareEnv, fakeExecutionContext());
    expect(asked.status).toBe(404);
  });

  it('survives readers that leave in the middle', async () => {
    const { file } = await publish(STORED, 'a.mp4', 'video/mp4');
    for (const range of ['', 'bytes=100-']) {
      const reader = (await get(file, range === '' ? {} : { range })).body?.getReader();
      await reader?.read();
      await reader?.cancel();
    }

    expect(isSame(await bodyOf(await get(file)), SERVED)).toBe(true);
  });

  it('sends a WebM the same way', async () => {
    const shape = { live: true, tags: 'end' } as const;
    const { file } = await publish(recording(shape, { clean: false }), 'a.webm', 'video/webm');

    expect(await bodyOf(await get(file))).toEqual(recording(shape, { clean: true }));
  });
});

describe('FileStore.snapshot (real R2)', () => {
  const files = createFileStore(env.FILES);
  const flip = (chunk: Uint8Array) => chunk.map((byte) => byte ^ 0xff);
  const read = async (spans: readonly ObjectSpan[], length: number) => bodyOf(new Response((await files.snapshot('files/spans').getSpans(spans, length))._unsafeUnwrap()));

  beforeEach(async () => {
    await env.FILES.put(
      'files/spans',
      Uint8Array.from({ length: 10 }, (_, index) => index),
    );
  });

  it('joins the spans in order, each rewritten or as it is', async () => {
    const spans = [
      { offset: 1, length: 2 },
      { offset: 3, length: 2, rewrite: flip },
      { offset: 8, length: 1 },
    ];

    expect([...(await read(spans, 5))]).toEqual([1, 2, 252, 251, 8]);
    expect([...(await read([{ offset: 4, length: 3 }], 3))]).toEqual([4, 5, 6]);
  });

  it.each([1, 3])('breaks the body off when it is not the %i bytes that were promised', async (length) => {
    await expect(read([{ offset: 0, length: 2, rewrite: flip }], length)).rejects.toThrow(/FixedLengthStream/);
  });

  it.each([
    [
      'replaced by other bytes',
      () =>
        env.FILES.put(
          'files/spans',
          Uint8Array.from({ length: 10 }, () => 77),
        ),
    ],
    ['deleted', () => env.FILES.delete('files/spans')],
  ])('reads nothing more of an object that was %s since the first read', async (_name, change) => {
    const snapshot = files.snapshot('files/spans');
    expect([...(await bodyOf(new Response((await snapshot.get({ offset: 0, length: 2 }))._unsafeUnwrap())))]).toEqual([0, 1]);
    expect([...(await bodyOf(new Response((await snapshot.getSpans([{ offset: 3, length: 1 }], 1))._unsafeUnwrap())))]).toEqual([3]);

    await change();

    expect((await snapshot.get({ offset: 0, length: 2 })).isErr()).toBe(true);
    expect((await snapshot.getSpans([{ offset: 0, length: 2 }], 2)).isErr()).toBe(true);
    expect((await snapshot.getSpans([{ offset: 0, length: 2, rewrite: flip }], 2)).isErr()).toBe(true);
  });

  it('breaks the body off when the object is replaced between two parts', async () => {
    const first = new Uint8Array(4 * 1024 * 1024).fill(1);
    await env.FILES.put('files/spans', first);
    const spans = [
      { offset: 0, length: first.length - 1, rewrite: flip },
      { offset: first.length - 1, length: 1 },
    ];
    const body = (await files.snapshot('files/spans').getSpans(spans, first.length))._unsafeUnwrap();
    await env.FILES.put('files/spans', new Uint8Array(first.length).fill(77));

    await expect(new Response(body).arrayBuffer()).rejects.toThrow(/changed|missing/);
  });

  it('reports a missing object before the answer starts, and breaks the body off when a later part fails', async () => {
    expect((await files.snapshot('files/none').getSpans([{ offset: 0, length: 1 }], 1)).isErr()).toBe(true);
    await expect(
      read(
        [
          { offset: 0, length: 2, rewrite: flip },
          { offset: 50, length: 2 },
        ],
        4,
      ),
    ).rejects.toThrow(/range/i);
  });
});

describe('an image on the share host (real R2)', () => {
  const PICTURE = segment(0xdb, new Uint8Array(60_000).fill(7));
  const parts = Array.from({ length: 30 }, () => PICTURE);

  it('is sent with its own length, several at a time', async () => {
    const { file } = await publish(join(SOI, segment(0xfe, ascii('SENTINEL')), DQT, ...parts, EOI, ascii('SENTINEL')), 'a.jpg', 'image/jpeg');
    const served = join(SOI, DQT, ...parts, EOI);
    const answers = await Promise.all(Array.from({ length: 6 }, async () => get(file)));

    for (const res of answers) {
      expect([res.status, res.headers.get('content-length'), res.headers.get('etag'), res.headers.get('accept-ranges')]).toEqual([200, String(served.length), TAG, 'none']);
      expect(isSame(await bodyOf(res), served)).toBe(true);
    }
  });
});

describe('what the share host says about the stored file', () => {
  it('names neither its digest nor its size, in the posts or in the headers', async () => {
    const { url, file } = await publish(STORED, 'a.mp4', 'video/mp4');
    const answers = [await (await get(`${url}/api/posts`)).text(), await (await get(`${url}/api/posts/1`)).text()];
    const res = await get(file, { range: 'bytes=0-0' });
    await res.arrayBuffer();

    for (const text of answers) {
      expect(text).toContain('a.mp4');
      expect(text).not.toMatch(/sha256|"bytes"/);
      expect(text).not.toContain(DIGEST);
    }
    expect(JSON.stringify([...res.headers])).not.toContain(DIGEST);
  });
});
