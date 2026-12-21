import { appendFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { nodeFS } from './platform-node.ts';
import { recordingFS } from './platform.fixture.ts';
import type { Place } from './events.ts';
import { markTurnStart, takeTurnTools } from './transcript-cursor.ts';
import { MAX_READ_BYTES } from './transcript.ts';

const PLACE: Place = { root: '/repo', home: '/home/u', realPath: (path) => path };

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

// Windows has no POSIX modes.
const isPOSIX = process.platform !== 'win32';

describe('takeTurnTools', () => {
  it('reads the tool calls written since the turn started', async () => {
    writeFileSync(dirs.transcript, toolUse('earlier turn'));
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('ls'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'ls' }]);
  });

  it('reads each tool call once across turns', async () => {
    writeFileSync(dirs.transcript, '');
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('ls'));
    await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE);
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('pwd'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'pwd' }]);
  });

  // A Stop that never ran (a timeout, a crash) leaves its calls to the next one instead of dropping them.
  it('keeps the cursor of an unread turn when the next turn starts', async () => {
    writeFileSync(dirs.transcript, '');
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('ls'));
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    appendFileSync(dirs.transcript, toolUse('pwd'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([
      { kind: 'command', command: 'ls' },
      { kind: 'command', command: 'pwd' },
    ]);
  });

  // A session that began before this version has no cursor: its earlier turns are not this turn's work.
  it('reads nothing without a cursor, and reads from the end of the file next time', async () => {
    writeFileSync(dirs.transcript, toolUse('before the upgrade'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([]);
    appendFileSync(dirs.transcript, toolUse('ls'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'ls' }]);
  });

  it('keeps a cursor per session', async () => {
    writeFileSync(dirs.transcript, toolUse('ls'));
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    await markTurnStart(nodeFS, dirs.data, 's2', join(dirs.transcript, '..', 'missing.jsonl'));
    appendFileSync(dirs.transcript, toolUse('pwd'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'pwd' }]);
  });

  // Tool output makes real turns of 10 MiB and more: one read of MAX_READ_BYTES would leave the rest to later turns.
  it('reads a turn longer than one read to its end', async () => {
    writeFileSync(dirs.transcript, '');
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    const output = `${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(MAX_READ_BYTES / 2) }] } })}\n`;
    appendFileSync(dirs.transcript, toolUse('ls') + output.repeat(5) + toolUse('pwd'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([
      { kind: 'command', command: 'ls' },
      { kind: 'command', command: 'pwd' },
    ]);
  });

  it('stops at maxBytes and leaves the rest to the next Stop', async () => {
    writeFileSync(dirs.transcript, '');
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    const output = `${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(MAX_READ_BYTES / 2) }] } })}\n`;
    appendFileSync(dirs.transcript, toolUse('ls') + output.repeat(5) + toolUse('pwd'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE, MAX_READ_BYTES)).toEqual([{ kind: 'command', command: 'ls' }]);
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'pwd' }]);
  });

  it('stops when one read uses maxBytes exactly', async () => {
    writeFileSync(dirs.transcript, '');
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    const output = `${JSON.stringify({ type: 'user', message: { content: [{ type: 'tool_result', content: 'x'.repeat(MAX_READ_BYTES / 2) }] } })}\n`;
    const firstRead = toolUse('ls') + output + toolUse('pwd');
    appendFileSync(dirs.transcript, firstRead + output + toolUse('cat') + output);
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE, Buffer.byteLength(firstRead))).toEqual([
      { kind: 'command', command: 'ls' },
      { kind: 'command', command: 'pwd' },
    ]);
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'cat' }]);
  });

  it('reads nothing from a missing transcript', async () => {
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([]);
  });

  // A cursor file that holds no byte offset reads as no cursor at all.
  it.each([
    ['a string', '"5"'],
    ['a fraction', '1.5'],
    ['a negative number', '-1'],
  ])('treats a cursor of %s as missing', async (_label, offset) => {
    writeFileSync(dirs.transcript, toolUse('earlier turn'));
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    const [cursor] = readdirSync(join(dirs.data, 'transcripts'));
    writeFileSync(join(dirs.data, 'transcripts', String(cursor)), `{"offset":${offset}}`);
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([]);
    appendFileSync(dirs.transcript, toolUse('ls'));
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([{ kind: 'command', command: 'ls' }]);
  });

  it('keeps the cursors under transcripts/ with no temporary file left behind', async () => {
    writeFileSync(dirs.transcript, toolUse('ls'));
    await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE);
    expect(readdirSync(dirs.data)).toEqual(['transcripts']);
    expect(readdirSync(join(dirs.data, 'transcripts'))).toEqual([expect.stringMatching(/^[0-9a-f]{16}\.json$/)]);
  });

  it('writes a cursor file readable by its owner only', async () => {
    writeFileSync(dirs.transcript, toolUse('ls'));
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    const [cursor] = readdirSync(join(dirs.data, 'transcripts'));
    expect(statSync(join(dirs.data, 'transcripts', String(cursor))).mode & 0o777).toBe(0o600);
  });

  it('has written the cursor before it renames it into place', async () => {
    writeFileSync(dirs.transcript, toolUse('ls'));
    const { fs, settled } = recordingFS(new Set(['write']));
    await markTurnStart(fs, dirs.data, 's1', dirs.transcript);
    expect(settled().filter((call) => call === 'write' || call === 'rename')).toEqual(['write', 'rename']);
    expect(readdirSync(join(dirs.data, 'transcripts'))).toEqual([expect.stringMatching(/^[0-9a-f]{16}\.json$/)]);
  });

  it.runIf(isPOSIX)('creates the cursor directory readable by its owner only', async () => {
    writeFileSync(dirs.transcript, toolUse('ls'));
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    expect(statSync(join(dirs.data, 'transcripts')).mode & 0o777).toBe(0o700);
  });

  // The hook fails open: a cursor it cannot write costs this turn's tool calls, never the hook itself.
  it('reads nothing and does not fail when the cursor cannot be written', async () => {
    writeFileSync(dirs.transcript, toolUse('ls'));
    await markTurnStart(nodeFS, dirs.data, 's1', dirs.transcript);
    const cursor = join(dirs.data, 'transcripts', String(readdirSync(join(dirs.data, 'transcripts')).find((name) => name.endsWith('.json'))));
    rmSync(cursor);
    mkdirSync(join(cursor, 'blocked'), { recursive: true });
    expect(await takeTurnTools(nodeFS, dirs.data, 's1', dirs.transcript, PLACE)).toEqual([]);
    await new Promise((resolve) => setTimeout(resolve, 50));
  });
});
