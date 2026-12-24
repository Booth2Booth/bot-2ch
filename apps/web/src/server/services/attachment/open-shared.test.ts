import { ascii, DQT, EOI, join, segment, SOI } from '@bot-2ch/domain/public-image/image.fixture';
import { AttachmentNotFoundError, StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { Attachment } from '@bot-2ch/domain/model';
import { errAsync, ok, err, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { FileStore } from '../../repositories/ports';
import { fileAttachment, imageAttachment, videoAttachment } from '../../attachment.fixture';
import { MAX_CLEANED_BYTES, openShared } from './open-shared';
import type { OpenOriginal } from './open-shared';

const KEY = 'files/x';
const PHOTO = join(SOI, segment(0xfe, ascii('SENTINEL')), DQT, EOI);
const CLEANED = join(SOI, DQT, EOI);
const HEIC = Uint8Array.from([0, 0, 0, 16, ...ascii('ftypheic'), 0, 0, 0, 0]);

const setup = (object: Uint8Array) => {
  const get = vi.fn<FileStore['get']>((_key, range) => {
    const bytes = range === undefined ? object : object.subarray(range.offset, range.offset + range.length);
    return okAsync(new Response(Uint8Array.from(bytes)).body ?? new ReadableStream());
  });
  const original = vi.fn<OpenOriginal>(() => okAsync({ kind: 'unsatisfiable' as const, attachment: imageAttachment }));
  const open = (attachment: Attachment) => openShared({ files: { get }, original }, attachment, KEY);
  return { get, original, open };
};

const photo = (bytes: number): Attachment => ({ ...imageAttachment, mime: 'image/jpeg', bytes });

describe('openShared', () => {
  it('answers a photo with what it takes to draw it, read whole', async () => {
    const { get, original, open } = setup(PHOTO);

    expect(await open(photo(PHOTO.length))).toEqual(ok({ kind: 'cleaned', attachment: photo(PHOTO.length), bytes: CLEANED }));
    expect(get.mock.calls).toEqual([[KEY, undefined]]);
    expect(original).not.toHaveBeenCalled();
  });

  it('cleans a photo that was stored as a file', async () => {
    const { open } = setup(PHOTO);
    const stored: Attachment = { ...fileAttachment, mime: 'image/jpeg', bytes: PHOTO.length };

    expect(await open(stored)).toEqual(ok({ kind: 'cleaned', attachment: stored, bytes: CLEANED }));
  });

  it('withholds a photo that cannot be read to its end', async () => {
    const { original, open } = setup(PHOTO.subarray(0, PHOTO.length - 2));

    expect(await open(photo(PHOTO.length - 2))).toEqual(err(new AttachmentNotFoundError(imageAttachment.id)));
    expect(original).not.toHaveBeenCalled();
  });

  it('withholds a photo too large to hold, without reading it', async () => {
    const { get, open } = setup(PHOTO);

    expect(MAX_CLEANED_BYTES).toBe(33_554_432);
    expect((await open(photo(MAX_CLEANED_BYTES))).isOk()).toBe(true);
    expect(await open(photo(MAX_CLEANED_BYTES + 1))).toEqual(err(new AttachmentNotFoundError(imageAttachment.id)));
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('reports a storage failure', async () => {
    const failure = new StorageUnavailableError();

    expect(await openShared({ files: { get: () => errAsync(failure) }, original: vi.fn<OpenOriginal>() }, photo(9), KEY)).toEqual(err(failure));
  });

  it('reports a body that breaks', async () => {
    const cause = new Error('reset');
    const broken = new ReadableStream<Uint8Array>({ start: (controller) => controller.error(cause) });

    expect(await openShared({ files: { get: () => okAsync(broken) }, original: vi.fn<OpenOriginal>() }, photo(9), KEY)).toEqual(err(new StorageUnavailableError({ cause })));
  });

  it('withholds an undetected file whose start is a HEIC photo', async () => {
    const { get, original, open } = setup(HEIC);
    const heic: Attachment = { ...fileAttachment, mime: 'application/octet-stream', bytes: 5000 };

    expect(await open(heic)).toEqual(err(new AttachmentNotFoundError(fileAttachment.id)));
    expect(get.mock.calls).toEqual([[KEY, { offset: 0, length: 64 }]]);
    expect(original).not.toHaveBeenCalled();
  });

  it.each([
    ['a video', videoAttachment, []],
    ['a document', fileAttachment, []],
    ['an undetected file', { ...fileAttachment, mime: 'application/octet-stream', bytes: 10 }, [[KEY, { offset: 0, length: 10 }]]],
    ['an empty file', { ...fileAttachment, mime: 'application/octet-stream', bytes: 0 }, []],
  ])('hands %s to the original', async (_name, attachment: Attachment, reads) => {
    const { get, original, open } = setup(ascii('plain text'));

    expect(await open(attachment)).toEqual(ok({ kind: 'unsatisfiable', attachment: imageAttachment }));
    expect(original).toHaveBeenCalledOnce();
    expect(get.mock.calls).toEqual(reads);
  });
});
