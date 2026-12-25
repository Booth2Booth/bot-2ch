import { StorageUnavailableError } from '@bot-2ch/domain/errors';
import type { AttachmentID } from '@bot-2ch/domain/model';
import { errAsync, okAsync } from 'neverthrow';
import { describe, expect, it, vi } from 'vitest';
import type { AttachmentRecord, AttachmentRepository } from '../../repositories/ports';
import { thread } from '../write.fixture';
import type { PreparedContent } from './content';
import { checkRules } from './rules';
import type { WriteDeps } from './writer';

const IMAGE = 'image' as AttachmentID;
const FILE = 'file' as AttachmentID;
const PICTURES = [{ type: 'attachment', props: { kinds: ['image'] } }];

const record = (id: AttachmentID, attachment: object | undefined): AttachmentRecord => ({ id, attachment }) as unknown as AttachmentRecord;

const setup = (records: readonly AttachmentRecord[]) => {
  const lookup = vi.fn<AttachmentRepository['lookup']>(() => okAsync(records));
  return { lookup, deps: { attachments: { lookup } } as unknown as WriteDeps };
};

const content = (attachmentIDs: readonly AttachmentID[]) => ({ text: '', bodyChars: 0, replyTo: [], attachmentIDs }) as unknown as PreparedContent;

describe('checkRules', () => {
  it('looks up the kinds of the attachments for a rule about them', async () => {
    const { lookup, deps } = setup([record(FILE, { kind: 'file' }), record(IMAGE, { kind: 'image' })]);

    expect((await checkRules(deps, thread({ rules: PICTURES }), content([FILE, IMAGE]))).isOk()).toBe(true);
    expect(lookup).toHaveBeenCalledExactlyOnceWith([FILE, IMAGE]);
  });

  it('refuses a post whose attachments are of another kind', async () => {
    const { deps } = setup([record(FILE, { kind: 'file' })]);

    expect((await checkRules(deps, thread({ rules: PICTURES }), content([FILE])))._unsafeUnwrapErr().code).toBe('THREAD_RULES_NOT_MET');
  });

  it.each([
    ['missing', []],
    ['gone', [record(IMAGE, undefined)]],
  ])('leaves an attachment that is %s to the write, which refuses it in its own words', async (_name, records) => {
    const { deps } = setup(records);

    expect((await checkRules(deps, thread({ rules: PICTURES }), content([IMAGE]))).isOk()).toBe(true);
  });

  it('reads nothing without a rule about attachments, or without attachments', async () => {
    const { lookup, deps } = setup([]);

    expect((await checkRules(deps, thread(), content([IMAGE]))).isOk()).toBe(true);
    expect((await checkRules(deps, thread({ rules: [{ type: 'attachment', props: {} }] }), content([])))._unsafeUnwrapErr().code).toBe('THREAD_RULES_NOT_MET');
    expect(lookup).not.toHaveBeenCalled();
  });

  it('passes on a failed read', async () => {
    const failed = new StorageUnavailableError();
    const deps = { attachments: { lookup: () => errAsync(failed) } } as unknown as WriteDeps;

    expect((await checkRules(deps, thread({ rules: PICTURES }), content([IMAGE])))._unsafeUnwrapErr()).toBe(failed);
  });
});
