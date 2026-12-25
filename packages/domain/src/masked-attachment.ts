import type { Attachment, MaskedAttachment, Post, ShownAttachment, ShownPost } from './model';
import type { Reader } from './reader';

/** All that anyone but a human reader learns about a masked attachment. */
export const maskedForm = ({ kind, id, bytes, state }: Attachment): MaskedAttachment => ({ kind: 'masked', of: kind, id, bytes, state });

export const withoutMasked = (attachment: Attachment): ShownAttachment => (attachment.masked ? maskedForm(attachment) : attachment);

export const postFor = (reader: Reader, post: Post): ShownPost => {
  if (reader === 'human' || post.state.kind === 'deleted') return post;
  return { ...post, state: { ...post.state, attachments: post.state.attachments.map(withoutMasked) } };
};
