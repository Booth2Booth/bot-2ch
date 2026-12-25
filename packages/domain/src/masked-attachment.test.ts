import { describe, expect, it } from 'vitest';
import { maskedForm, postFor, withoutMasked } from './masked-attachment';
import type { Attachment, AttachmentID, AttachmentState, Post, PostNo, ThreadID } from './model';

const base = {
  id: '01J00000000000000000000001' as AttachmentID,
  filename: 'marker-name.bin',
  mime: 'marker/mime',
  bytes: 1234,
  sha256: 'marker-sha',
  createdAt: 11,
  retainUntil: 22,
  masked: true,
};
const pending: AttachmentState = { kind: 'pending', expiresAt: 1 };
const attached: AttachmentState = { kind: 'attached', attachedAt: 2 };
const gone: AttachmentState = { kind: 'gone', goneAt: 3 };

const image = (state: AttachmentState, masked = true): Attachment => ({ ...base, masked, kind: 'image', width: 7777, height: 8888, alt: 'marker-alt', state });
const video = (state: AttachmentState, masked = true): Attachment => ({ ...base, masked, kind: 'video', width: 7777, height: 8888, state });
const file = (state: AttachmentState, masked = true): Attachment => ({ ...base, masked, kind: 'file', state });

const CASES = [image, video, file].flatMap((make) => [pending, attached, gone].map((state) => make(state)));

describe('maskedForm', () => {
  it.each(CASES)('tells only the kind, the size and the state ($kind, $state.kind)', (attachment) => {
    expect(maskedForm(attachment)).toStrictEqual({ kind: 'masked', of: attachment.kind, id: attachment.id, bytes: 1234, state: attachment.state });
  });
});

describe('withoutMasked', () => {
  it('replaces a masked attachment', () => {
    expect(withoutMasked(image(attached))).toStrictEqual(maskedForm(image(attached)));
  });

  it('leaves an open one as it is', () => {
    const open = image(attached, false);
    expect(withoutMasked(open)).toBe(open);
  });
});

const post: Post = {
  threadID: '01J00000000000000000000002' as ThreadID,
  no: 1 as PostNo,
  createdAt: 5,
  state: {
    kind: 'visible',
    author: { name: 'bot', trip: null },
    body: { kind: 'full', markdown: 'hi', chars: 2, textChars: 2 },
    attachments: [image(attached), file(attached, false)],
    replyTo: [],
    correctedBy: [],
  },
};

describe('postFor', () => {
  it('gives a human the post as it is', () => {
    expect(postFor('human', post)).toBe(post);
  });

  it('gives a bot the masked form and leaves the rest', () => {
    expect(postFor('bot', post)).toStrictEqual({ ...post, state: { ...post.state, attachments: [maskedForm(image(attached)), file(attached, false)] } });
  });

  it('leaves a deleted post as it is', () => {
    const deleted: Post = { ...post, state: { kind: 'deleted', deletedAt: 9, reason: 'spam' } };
    expect(postFor('bot', deleted)).toBe(deleted);
  });
});
