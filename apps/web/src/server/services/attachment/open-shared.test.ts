import { PLAIN_BYTES } from '@bot-2ch/domain/byte-patch';
import type { ByteRange } from '@bot-2ch/domain/byte-range';
import { AttachmentNotFoundError, StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { Attachment } from '@bot-2ch/domain/model';
import { ascii, DQT, EOI, join, segment, SOI } from '@bot-2ch/domain/public-image/image.fixture';
import { box, fragmented, FTYP, movie, recording } from '@bot-2ch/domain/public-video/video.fixture';
import { err, errAsync, ok, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import { fileAttachment, imageAttachment, videoAttachment } from '../../attachment.fixture';
import type { SharedContent } from '../types';
import { MAX_CLEANED_BYTES, openShared } from './open-shared';
import type { OpenOriginal } from './open-shared';
import { storedObject } from './stored-object.fixture';

const KEY = 'files/x';
const FULL: ByteRange = { kind: 'full' };
const PHOTO = join(SOI, segment(0xfe, ascii('SENTINEL')), DQT, EOI);
const CLEANED = join(SOI, DQT, EOI);
const HEIC = Uint8Array.from([0, 0, 0, 16, ...ascii('ftypheic'), 0, 0, 0, 0]);
const DIRTY = { clean: false };
const CLEAN = { clean: true };

const setup = (object: Uint8Array) => {
  const files = storedObject(object);
  const original = vi.fn<OpenOriginal>(() => okAsync({ kind: 'unsatisfiable' as const, attachment: imageAttachment }));
  const open = (attachment: Attachment, range: ByteRange = FULL) => openShared({ files, original }, attachment, KEY, range);
  return { files, original, open };
};

const photo = (bytes: number): Attachment => ({ ...imageAttachment, mime: 'image/jpeg', bytes });

const missing = err(new AttachmentNotFoundError(imageAttachment.id));

/** The content with its body read, so that it compares by value. */
const drained = async (content: SharedContent) => ('body' in content ? { ...content, body: new Uint8Array(await new Response(content.body).arrayBuffer()) } : content);

const read = async (opening: ReturnType<typeof openShared>) => {
  const result = await opening;
  return result.isOk() ? ok(await drained(result.value)) : result;
};

describe('openShared: images', () => {
  it('answers a photo with what it takes to draw it', async () => {
    const { files, original, open } = setup(PHOTO);

    expect(await read(open(photo(PHOTO.length)))).toEqual(ok({ kind: 'cleaned', attachment: photo(PHOTO.length), length: CLEANED.length, body: CLEANED }));
    expect(files.getSpans.mock.calls.map(([spans, length]) => [spans.map(({ offset, length: bytes }) => [offset, bytes]), length])).toEqual([[[[0, PHOTO.length]], CLEANED.length]]);
    expect(original).not.toHaveBeenCalled();
    expect(files.snapshot.mock.calls).toEqual([[KEY]]);
  });

  it('does not read what lies behind the last part it keeps', async () => {
    const { files, open } = setup(join(PHOTO, ascii('SENTINEL')));

    expect((await read(open(photo(PHOTO.length + 8)))).map((content) => 'body' in content && content.body)).toEqual(ok(CLEANED));
    expect(files.getSpans.mock.calls[0]?.[0][0]?.length).toBe(PHOTO.length);
  });

  it('leaves the inside of a long photo to the runtime', async () => {
    const SOS = segment(0xda, [1, 1]);
    const photoBytes = join(SOI, segment(0xfe, ascii('SENTINEL')), SOS, new Uint8Array(PLAIN_BYTES + 100).fill(1), EOI);
    const { files, open } = setup(photoBytes);
    const from = photoBytes.length - EOI.length - PLAIN_BYTES - 100 - SOS.length;

    const content = (await read(open(photo(photoBytes.length))))._unsafeUnwrap();
    expect('body' in content && content.body instanceof Uint8Array && Buffer.from(content.body).equals(Buffer.from(join(SOI, photoBytes.subarray(from))))).toBe(true);
    expect(files.getSpans.mock.calls[0]?.[0].map(({ offset, length, rewrite }) => [offset, length, rewrite === undefined])).toEqual([
      [0, from + 1, false],
      [from + 1, photoBytes.length - from - 2, true],
      [photoBytes.length - 1, 1, false],
    ]);
  });

  it('cleans a photo that was stored as a file, whole for a range', async () => {
    const { open } = setup(PHOTO);
    const stored: Attachment = { ...fileAttachment, mime: 'image/jpeg', bytes: PHOTO.length };

    expect(await read(open(stored, { kind: 'partial', offset: 1, length: 2 }))).toEqual(ok({ kind: 'cleaned', attachment: stored, length: CLEANED.length, body: CLEANED }));
  });

  it('withholds a photo that cannot be read to its end', async () => {
    const { files, original, open } = setup(PHOTO.subarray(0, PHOTO.length - 2));

    expect(await open(photo(PHOTO.length - 2))).toEqual(missing);
    expect(files.getSpans).not.toHaveBeenCalled();
    expect(original).not.toHaveBeenCalled();
  });

  it('withholds a photo too large to read twice, without reading it', async () => {
    const { files, open } = setup(join(PHOTO, new Uint8Array(MAX_CLEANED_BYTES - PHOTO.length)));

    expect(MAX_CLEANED_BYTES).toBe(33_554_432);
    expect((await open(photo(MAX_CLEANED_BYTES))).isOk()).toBe(true);
    expect(await open(photo(MAX_CLEANED_BYTES + 1))).toEqual(missing);
    expect(files.get).toHaveBeenCalledTimes(1);
  });

  it('withholds an undetected file whose start is a HEIC photo', async () => {
    const { files, original, open } = setup(HEIC);
    const heic: Attachment = { ...fileAttachment, mime: 'application/octet-stream', bytes: HEIC.length };

    expect(await open(heic)).toEqual(err(new AttachmentNotFoundError(fileAttachment.id)));
    expect(files.get).toHaveBeenCalledTimes(1);
    expect(original).not.toHaveBeenCalled();
  });
});

describe('openShared: movies', () => {
  const MOVIE = movie({ moov: 'end' }, DIRTY);
  const SERVED = movie({ moov: 'end' }, CLEAN);
  const RECORDING = recording({ live: true, tags: 'end' }, DIRTY);
  const video = (bytes: Uint8Array, mime = 'video/mp4'): Attachment => ({ ...videoAttachment, mime, bytes: bytes.length });

  it.each([
    ['an MP4', 'video/mp4', MOVIE, SERVED],
    ['an MP4 in fragments', 'video/mp4', fragmented(DIRTY), fragmented(CLEAN)],
    ['a WebM', 'video/webm', RECORDING, recording({ live: true, tags: 'end' }, CLEAN)],
    ['a movie that upload could not name', 'application/octet-stream', MOVIE, SERVED],
  ])('answers %s with what it takes to play it, at the same length', async (_name, mime, stored, served) => {
    const { original, open } = setup(stored);

    expect(served.length).toBe(stored.length);
    expect(await read(open(video(stored, mime)))).toEqual(ok({ kind: 'whole', attachment: video(stored, mime), body: served }));
    expect(original).not.toHaveBeenCalled();
  });

  it('judges an unnamed file by its first 64 bytes, however many arrive with them', async () => {
    const brands = Array.from({ length: 14 }, () => 'isom').join('');
    const stored = join(box('ftyp', ascii('isom'), new Uint8Array(4), ascii(`${brands}heic`)), fragmented(DIRTY).subarray(FTYP.length));
    const kindFor = async (chunkBytes: number) => {
      const files = storedObject(stored, chunkBytes);
      return (await openShared({ files, original: vi.fn<OpenOriginal>() }, video(stored, 'application/octet-stream'), KEY, FULL)).map(({ kind }) => kind);
    };

    expect([await kindFor(16), await kindFor(4096)]).toEqual([ok('whole'), ok('whole')]);
  });

  it('answers any range with that slice of the whole answer', async () => {
    const { open } = setup(MOVIE);

    for (let offset = 0; offset < MOVIE.length; offset = offset + 211) {
      const range = { offset, length: Math.min(97, MOVIE.length - offset) };
      expect(await read(open(video(MOVIE), { kind: 'partial', ...range }))).toEqual(ok({ kind: 'part', attachment: video(MOVIE), range, body: SERVED.subarray(offset, offset + range.length) }));
    }
  });

  it('leaves a range without a patch to the runtime', async () => {
    const { files, open } = setup(MOVIE);
    await open(video(MOVIE), { kind: 'partial', offset: 0, length: 20 });

    expect(files.getSpans.mock.calls).toEqual([[[{ offset: 0, length: 20 }], 20]]);
  });

  it('answers a range past the end as unsatisfiable, once the movie was understood', async () => {
    const { files, open } = setup(MOVIE);

    expect(await open(video(MOVIE), { kind: 'unsatisfiable' })).toEqual(ok({ kind: 'unsatisfiable', attachment: video(MOVIE) }));
    expect(files.getSpans).not.toHaveBeenCalled();
    expect((await setup(MOVIE.subarray(0, -1)).open(video(MOVIE.subarray(0, -1)), { kind: 'unsatisfiable' })).isErr()).toBe(true);
  });

  it.each(['video/mp4', 'video/webm'])('withholds a %s that cannot be read', async (mime) => {
    const { original, open } = setup(ascii('not a movie'));

    expect(await open({ ...videoAttachment, mime, bytes: 11 })).toEqual(err(new AttachmentNotFoundError(videoAttachment.id)));
    expect(original).not.toHaveBeenCalled();
  });
});

describe('openShared: the rest', () => {
  it.each([
    ['a document', fileAttachment, 0],
    ['an undetected file', { ...fileAttachment, mime: 'application/octet-stream', bytes: 10 }, 1],
    ['an empty file', { ...fileAttachment, mime: 'application/octet-stream', bytes: 0 }, 0],
  ])('hands %s to the original', async (_name, attachment: Attachment, reads) => {
    const { files, original, open } = setup(ascii('plain text'));

    expect(await open(attachment)).toEqual(ok({ kind: 'unsatisfiable', attachment: imageAttachment }));
    expect(original).toHaveBeenCalledOnce();
    expect(files.get).toHaveBeenCalledTimes(reads);
  });

  it.each([photo(PHOTO.length), { ...videoAttachment, bytes: PHOTO.length }])('reports a storage failure', async (attachment) => {
    const failure = new StorageUnavailableError();
    const original = vi.fn<OpenOriginal>();
    const { getSpans } = storedObject(PHOTO);

    expect(await openShared({ files: { snapshot: () => ({ get: () => errAsync(failure), getSpans }) }, original }, attachment, KEY, FULL)).toEqual(err(failure));
  });

  it('reports a failure of the second read, as when the object was replaced, and never sends the original', async () => {
    const failure = new StorageUnavailableError();
    const files = { snapshot: () => ({ get: storedObject(PHOTO).get, getSpans: () => errAsync(failure) }) };

    const original = vi.fn<OpenOriginal>();

    expect(await openShared({ files, original }, photo(PHOTO.length), KEY, FULL)).toEqual(err(failure));
    expect(original).not.toHaveBeenCalled();
  });
});
