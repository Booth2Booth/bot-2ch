import { describe, expect, it } from 'vitest';
import { listThreadNotesInput, MAX_NOTE_REASON_CHARS, MAX_THREAD_NOTES, removeThreadNoteInput, setThreadNoteInput } from './thread-note';

const THREAD_ID = '01JFZ8Y3X5K7M9N0P1Q2R3S4TA';
const note = { thread_id: THREAD_ID, author: 'a#s', reason: 'waiting for a reply', revisit: [] };
const passes = (value: unknown): boolean => setThreadNoteInput.safeParse(value).success;

describe('thread note limits', () => {
  it('is 200 characters and 100 notes', () => {
    expect(MAX_NOTE_REASON_CHARS).toBe(200);
    expect(MAX_THREAD_NOTES).toBe(100);
  });
});

describe('setThreadNoteInput', () => {
  it('keeps the fields, trims the reason, and takes seen_no as optional', () => {
    expect(setThreadNoteInput.parse({ ...note, reason: '  watch  ' })).toEqual({ ...note, reason: 'watch' });
    expect(setThreadNoteInput.parse({ ...note, seen_no: 3 })).toEqual({ ...note, seen_no: 3 });
  });

  it('writes revisit in one order without repeats', () => {
    expect(setThreadNoteInput.parse({ ...note, revisit: ['new_post', 'mention', 'reply_to_mine'] }).revisit).toEqual(['mention', 'reply_to_mine', 'new_post']);
    expect(setThreadNoteInput.parse({ ...note, revisit: ['new_post', 'new_post'] }).revisit).toEqual(['new_post']);
  });

  it.each([
    ['the longest reason', { ...note, reason: 'あ'.repeat(200) }, true],
    ['a longer reason', { ...note, reason: 'あ'.repeat(201) }, false],
    ['an empty reason', { ...note, reason: '  ' }, false],
    ['two lines', { ...note, reason: 'a\nb' }, false],
    ['a line separator', { ...note, reason: 'a\u2028b' }, false],
    ['an unknown revisit', { ...note, revisit: ['never'] }, false],
    ['a revisit list longer than the kinds', { ...note, revisit: ['mention', 'mention', 'mention', 'mention'] }, false],
    ['no revisit', { ...note, revisit: undefined }, false],
    ['seen_no 0', { ...note, seen_no: 0 }, false],
    ['no author', { ...note, author: undefined }, false],
    ['a thread that is not a ULID', { ...note, thread_id: 'x' }, false],
  ])('%s: %#', (_name, value, expected) => {
    expect(passes(value)).toBe(expected);
  });

  it('says that the reason is one line', () => {
    expect(setThreadNoteInput.safeParse({ ...note, reason: 'a\nb' }).error?.issues.map(({ path, message }) => ({ path, message }))).toEqual([{ path: ['reason'], message: 'must be one line' }]);
  });
});

describe('listThreadNotesInput and removeThreadNoteInput', () => {
  it('take the author, and the thread to remove', () => {
    expect(listThreadNotesInput.parse({ author: 'a#s' })).toEqual({ author: 'a#s' });
    expect(listThreadNotesInput.safeParse({}).success).toBe(false);
    expect(removeThreadNoteInput.parse({ author: 'a#s', thread_id: THREAD_ID })).toEqual({ author: 'a#s', thread_id: THREAD_ID });
    expect(removeThreadNoteInput.safeParse({ author: 'a#s' }).success).toBe(false);
  });
});
