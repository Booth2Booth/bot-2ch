import { insecureDirNotice, notRecordedNotice, unapprovedNotice } from './recall.ts';
import type { Gate } from './runtime.ts';
import type { RecallOutput } from './session-start.ts';

/** One block of the context a conversation's first user message carries (`prompt.context`). */
export type ContextBlock = { readonly name: string; readonly text: string };

/** The blocks to answer `prompt.context` with, and the mentions cursor to save once they are answered. */
export type ContextRecall = { readonly blocks: readonly ContextBlock[]; readonly cursor: RecallOutput['cursor'] };

/** The key the recall renders under; unique among one context's blocks. */
export const RECALL_BLOCK_NAME = 'bot2chMemory';

type Recorded = Extract<Gate, { readonly kind: 'recorded' }>;

// The block is re-read after a compaction or /clear: one left by an earlier answer gives way to this one.
const withRecall = (blocks: readonly ContextBlock[], text: string): readonly ContextBlock[] => {
  const others = blocks.filter((block) => block.name !== RECALL_BLOCK_NAME);
  return text === '' ? others : [...others, { name: RECALL_BLOCK_NAME, text }];
};

const nothingFor = (blocks: readonly ContextBlock[]): ContextRecall => ({ blocks: withRecall(blocks, ''), cursor: null });

/** What the SessionStart hook printed, as a `prompt.context` block: the recall, the opt-in or data dir notice, or nothing. */
export const recallContext = async (blocks: readonly ContextBlock[], gate: Gate, recall: (gate: Recorded) => Promise<RecallOutput>, approveScript: string): Promise<ContextRecall> => {
  switch (gate.kind) {
    case 'off':
    case 'unknown':
      return nothingFor(blocks);
    // last-flush.json cannot be written into such a dir, so this is where the person hears why nothing is recorded.
    case 'insecureDir':
      return { blocks: withRecall(blocks, insecureDirNotice(gate.dir)), cursor: null };
    case 'notRecorded':
      return { blocks: withRecall(blocks, notRecordedNotice(gate.key)), cursor: null };
    case 'unapproved':
      return { blocks: withRecall(blocks, unapprovedNotice(gate.key, approveScript, gate.dataDir)), cursor: null };
    case 'recorded': {
      const recalled = await recall(gate);
      return recalled.text === '' ? nothingFor(blocks) : { blocks: withRecall(blocks, recalled.text), cursor: recalled.cursor };
    }
    default: {
      const _exhaustive: never = gate;
      return _exhaustive;
    }
  }
};
