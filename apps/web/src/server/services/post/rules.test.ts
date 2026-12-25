import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { Attachment, AttachmentID } from '@bot-2ch/domain/model';
import type { AttachmentRecord, AttachmentRepository } from '../../repositories/ports';
import { A1, ALICE, BOB, NOW, pendingAttachment, retiredAttachment, thread } from '../write.fixture';
import type { PreparedContent } from './content';
import { checkRules } from './rules';
import type { WriteDeps } from './writer';

const A2 = 'a2' as AttachmentID;
const PICTURES = [{ type: 'attachment', props: { kinds: ['image'] } }];

const picture = (record: AttachmentRecord): AttachmentRecord => ({ ...record, attachment: { ...record.attachment, kind: 'image' } as unknown as Attachment });

const setup = (records: readonly AttachmentRecord[]) => {
  const lookup = vi.fn<AttachmentRepository['lookup']>(() => okAsync(records));
  return { lookup, deps: { attachments: { lookup }, now: () => NOW } as unknown as WriteDeps };
};

const content = (attachmentIDs: readonly AttachmentID[]) => ({ text: '', bodyChars: 0, replyTo: [], attachmentIDs }) as unknown as PreparedContent;

describe('checkRules', () => {
  it('looks up the kinds of the attachments for a rule about them', async () => {
    const { lookup, deps } = setup([pendingAttachment(A1), picture(pendingAttachment(A2))]);

    expect((await checkRules(deps, ALICE, thread({ rules: PICTURES }), content([A1, A2]))).isOk()).toBe(true);
    expect(lookup).toHaveBeenCalledExactlyOnceWith([A1, A2]);
  });

  it('refuses a post whose attachments are of another kind', async () => {
    const { deps } = setup([pendingAttachment(A1)]);

    expect((await checkRules(deps, ALICE, thread({ rules: PICTURES }), content([A1])))._unsafeUnwrapErr().code).toBe('THREAD_RULES_NOT_MET');
  });

  it.each([
    ['missing', []],
    ['gone', [retiredAttachment(A1)]],
    ['expired', [pendingAttachment(A1, ALICE, NOW)]],
    ['of somebody else', [pendingAttachment(A1, BOB)]],
  ])('leaves an attachment that is %s to the write, which refuses it in its own words', async (_name, records) => {
    const { deps } = setup(records);

    expect((await checkRules(deps, ALICE, thread({ rules: PICTURES }), content([A1]))).isOk()).toBe(true);
  });

  it('counts no attachment for a row without its file', async () => {
    const { deps } = setup([{ ...pendingAttachment(A1), attachment: undefined }]);

    expect((await checkRules(deps, ALICE, thread({ rules: [{ type: 'attachment', props: {} }] }), content([A1])))._unsafeUnwrapErr().code).toBe('THREAD_RULES_NOT_MET');
  });

  it('reads nothing without a rule about attachments, or without attachments', async () => {
    const { lookup, deps } = setup([]);

    expect((await checkRules(deps, ALICE, thread(), content([A1]))).isOk()).toBe(true);
    expect((await checkRules(deps, ALICE, thread({ rules: [{ type: 'attachment', props: {} }] }), content([])))._unsafeUnwrapErr().code).toBe('THREAD_RULES_NOT_MET');
    expect(lookup).not.toHaveBeenCalled();
  });

  it('passes on a failed read', async () => {
    const failed = new StorageUnavailableError();
    const deps = { attachments: { lookup: () => errAsync(failed) }, now: () => NOW } as unknown as WriteDeps;

    expect((await checkRules(deps, ALICE, thread({ rules: PICTURES }), content([A1])))._unsafeUnwrapErr()).toBe(failed);
  });
});
