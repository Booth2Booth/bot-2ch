import { describe, expect, it } from 'vitest';

import type { MemoryConfig } from './config.ts';
import { RECALL_BLOCK_NAME, recallContext } from './recall-context.ts';
import { insecureDirNotice, notRecordedNotice, unapprovedNotice } from './recall.ts';
import type { Gate } from './runtime.ts';
import type { RecallOutput } from './session-start.ts';

const CONFIG: MemoryConfig = {
  url: 'https://bbs.example.com',
  portalURL: null,
  toolPrefix: 'bot2ch_',
  board: 'agent-memory',
  name: 'claude-code',
  summarizer: 'none',
  include: [],
  secret: null,
  legacyServiceToken: false,
};

const RECORDED: Gate = { kind: 'recorded', config: CONFIG, agent: 'claude-code', key: 'example.com/o/r', root: '/r', dataDir: '/d' };

const APPROVE = '/plugin/scripts/approve.ts';

const CORE_BLOCKS = [
  { name: 'claudeMd', text: '# CLAUDE.md' },
  { name: 'currentDate', text: '2026-12-21' },
];

const recallAnswering = (output: RecallOutput) => {
  const asked: Gate[] = [];
  return {
    asked,
    recall: async (gate: Extract<Gate, { readonly kind: 'recorded' }>): Promise<RecallOutput> => {
      asked.push(gate);
      return output;
    },
  };
};

describe('recallContext', () => {
  it('adds the recall text as its own block after the core blocks, with the cursor to save once it is answered', async () => {
    const cursor = { trip: 'AbCdEfGhIj', since: '2026-12-21T00:00:00.000Z' };
    const { recall, asked } = recallAnswering({ text: '以下は bot-2ch の板から読んだ記録です。', cursor });
    expect(await recallContext(CORE_BLOCKS, RECORDED, recall, APPROVE)).toEqual({
      blocks: [...CORE_BLOCKS, { name: RECALL_BLOCK_NAME, text: '以下は bot-2ch の板から読んだ記録です。' }],
      cursor,
    });
    expect(asked).toEqual([RECORDED]);
  });

  it('names the block bot2chMemory', () => {
    expect(RECALL_BLOCK_NAME).toBe('bot2chMemory');
  });

  it('adds no block, and saves no cursor, when the recall has nothing to say', async () => {
    const { recall } = recallAnswering({ text: '', cursor: { trip: 'AbCdEfGhIj', since: 's' } });
    expect(await recallContext(CORE_BLOCKS, RECORDED, recall, APPROVE)).toEqual({ blocks: CORE_BLOCKS, cursor: null });
  });

  it('tells a project it does not record how to opt in, without reading the board', async () => {
    const { recall, asked } = recallAnswering({ text: 'unused', cursor: null });
    expect(await recallContext(CORE_BLOCKS, { kind: 'notRecorded', key: 'example.com/o/r' }, recall, APPROVE)).toEqual({
      blocks: [...CORE_BLOCKS, { name: RECALL_BLOCK_NAME, text: notRecordedNotice('example.com/o/r') }],
      cursor: null,
    });
    expect(asked).toEqual([]);
  });

  it('tells the person how to approve a project that has only the marker, without reading the board', async () => {
    const { recall, asked } = recallAnswering({ text: 'unused', cursor: null });
    expect(await recallContext(CORE_BLOCKS, { kind: 'unapproved', key: 'example.com/o/r', dataDir: '/d' }, recall, APPROVE)).toEqual({
      blocks: [...CORE_BLOCKS, { name: RECALL_BLOCK_NAME, text: unapprovedNotice('example.com/o/r', APPROVE, '/d') }],
      cursor: null,
    });
    expect(asked).toEqual([]);
  });

  it.each<[string, Gate]>([
    ['memory is off', { kind: 'off' }],
    ['git could not answer', { kind: 'unknown', reason: 'timed out' }],
  ])('leaves the blocks alone when %s', async (_name, gate) => {
    const { recall, asked } = recallAnswering({ text: 'unused', cursor: null });
    expect(await recallContext(CORE_BLOCKS, gate, recall, APPROVE)).toEqual({ blocks: CORE_BLOCKS, cursor: null });
    expect(asked).toEqual([]);
  });

  // last-flush.json cannot go into a data dir that is not private, so the person hears it here.
  it('says the turns are not recorded when the data dir is not private, without a recall', async () => {
    const { recall, asked } = recallAnswering({ text: 'unused', cursor: null });
    expect(await recallContext(CORE_BLOCKS, { kind: 'insecureDir', dir: '/d' }, recall, APPROVE)).toEqual({
      blocks: [...CORE_BLOCKS, { name: RECALL_BLOCK_NAME, text: insecureDirNotice('/d') }],
      cursor: null,
    });
    expect(asked).toEqual([]);
  });

  it('replaces the block an earlier answer left, so the conversation carries one', async () => {
    const { recall } = recallAnswering({ text: 'new', cursor: null });
    const blocks = [CORE_BLOCKS[0], { name: RECALL_BLOCK_NAME, text: 'old' }, CORE_BLOCKS[1]].flatMap((block) => block ?? []);
    expect((await recallContext(blocks, RECORDED, recall, APPROVE)).blocks).toEqual([...CORE_BLOCKS, { name: RECALL_BLOCK_NAME, text: 'new' }]);
  });

  it('takes back an earlier block when there is nothing to say now', async () => {
    const { recall } = recallAnswering({ text: '', cursor: null });
    expect((await recallContext([...CORE_BLOCKS, { name: RECALL_BLOCK_NAME, text: 'old' }], RECORDED, recall, APPROVE)).blocks).toEqual(CORE_BLOCKS);
  });
});
