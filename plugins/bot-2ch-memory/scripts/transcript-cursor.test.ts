import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { Place } from './events.ts';
import { markTurnStart, takeTurnTools } from './transcript-cursor.ts';

const PLACE: Place = { root: '/repo', home: '/home/u' };

const toolUse = (command: string): string => `${JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } })}\n`;

const dirs = { data: '', transcript: '' };
beforeEach(() => {
  dirs.data = mkdtempSync(join(tmpdir(), 'bot2ch-data-'));
  const dir = mkdtempSync(join(tmpdir(), 'bot2ch-transcript-'));
  dirs.transcript = join(dir, 'session.jsonl');
});
afterEach(() => {
  rmSync(dirs.data, { recursive: true, force: true });
  rmSync(join(dirs.transcript, '..'), { recursive: true, force: true });
});

describe('takeTurnTools', () => {
  it('reads the tool calls written since the turn started', async () => {
    writeFileSync(dirs.transcript, toolUse('earlier turn'));
    await markTurnStart(dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('ls'));
    expect(await takeTurnTools(dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'ls' }]);
  });

  it('reads each tool call once across turns', async () => {
    writeFileSync(dirs.transcript, '');
    await markTurnStart(dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('ls'));
    await takeTurnTools(dirs.data, 's1', dirs.transcript, PLACE);
    await markTurnStart(dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('pwd'));
    expect(await takeTurnTools(dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'pwd' }]);
  });

  // A Stop that never ran (a timeout, a crash) leaves its calls to the next one instead of dropping them.
  it('keeps the cursor of an unread turn when the next turn starts', async () => {
    writeFileSync(dirs.transcript, '');
    await markTurnStart(dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('ls'));
    await markTurnStart(dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('pwd'));
    expect(await takeTurnTools(dirs.data, 's1', dirs.transcript, PLACE)).toEqual([
      { kind: 'command', command: 'ls' },
      { kind: 'command', command: 'pwd' },
    ]);
  });

  // A session that began before this version has no cursor: its earlier turns are not this turn's work.
  it('reads nothing without a cursor, and reads from the end of the file next time', async () => {
    writeFileSync(dirs.transcript, toolUse('before the upgrade'));
    expect(await takeTurnTools(dirs.data, 's1', dirs.transcript, PLACE)).toEqual([]);
    appendFileSync(dirs.transcript, toolUse('ls'));
    expect(await takeTurnTools(dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'ls' }]);
  });

  it('keeps a cursor per session', async () => {
    writeFileSync(dirs.transcript, toolUse('ls'));
    await markTurnStart(dirs.data, 's1', dirs.transcript);
    await markTurnStart(dirs.data, 's2', join(dirs.transcript, '..', 'missing.jsonl'));
    appendFileSync(dirs.transcript, toolUse('pwd'));
    expect(await takeTurnTools(dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'pwd' }]);
  });

  it('reads nothing from a missing transcript', async () => {
    await markTurnStart(dirs.data, 's1', dirs.transcript);
    expect(await takeTurnTools(dirs.data, 's1', dirs.transcript, PLACE)).toEqual([]);
  });
});
