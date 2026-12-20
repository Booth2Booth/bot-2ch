import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import type { Place } from './events.ts';
import { MAX_READ_BYTES, readToolEventsSince } from './transcript.ts';

const PLACE: Place = { root: '/repo', home: '/home/u', realPath: (path) => path };

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

const transcriptOf = (text: string): string => {
  const dir = mkdtempSync(join(tmpdir(), 'bot2ch-transcript-'));
  dirs.push(dir);
  const path = join(dir, 'session.jsonl');
  writeFileSync(path, text);
  return path;
};

const toolUse = (name: string, input: object): string => JSON.stringify({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_1', name, input }] } });

const lines = (...records: readonly string[]): string => records.map((record) => `${record}\n`).join('');

describe('readToolEventsSince', () => {
  it('turns the tool calls of assistant records into spool events', async () => {
    const text = lines(toolUse('Bash', { command: 'pnpm test' }), toolUse('Edit', { file_path: '/repo/a.ts', old_string: 'x', new_string: 'y' }), toolUse('Read', { file_path: '/repo/b.ts' }));
    expect(await readToolEventsSince(transcriptOf(text), 0, PLACE)).toEqual({
      events: [
        { kind: 'command', command: 'pnpm test' },
        { kind: 'edit', path: 'a.ts' },
        { kind: 'tool', name: 'Read' },
      ],
      nextOffset: Buffer.byteLength(text),
    });
  });

  it('reads every tool call of one assistant record', async () => {
    const record = JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: 'hi' },
          { type: 'tool_use', name: 'Bash', input: { command: 'ls' } },
          { type: 'tool_use', name: 'Bash', input: { command: 'pwd' } },
        ],
      },
    });
    expect((await readToolEventsSince(transcriptOf(lines(record)), 0, PLACE)).events).toEqual([
      { kind: 'command', command: 'ls' },
      { kind: 'command', command: 'pwd' },
    ]);
  });

  // api-request-blob repeats the tool calls an assistant record already carries.
  it('reads no other record type', async () => {
    const blob = JSON.stringify({ type: 'api-request-blob', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'ls' } }] } });
    const user = JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_1', content: 'ok' }] } });
    expect((await readToolEventsSince(transcriptOf(lines(blob, user)), 0, PLACE)).events).toEqual([]);
  });

  // A server_tool_use block (web search and the like) runs on Anthropic's side, not in the project.
  it('reads only tool_use blocks that carry a string name', async () => {
    const record = JSON.stringify({
      type: 'assistant',
      message: {
        content: [
          { type: 'server_tool_use', name: 'web_search', input: { query: 'x' } },
          { type: 'tool_use', name: 42, input: {} },
          { type: 'tool_use', name: 'Bash', input: { command: 'ls' } },
        ],
      },
    });
    expect((await readToolEventsSince(transcriptOf(lines(record)), 0, PLACE)).events).toEqual([{ kind: 'command', command: 'ls' }]);
  });

  it('reads no tool call from an assistant record whose content is a string', async () => {
    const text = JSON.stringify({ type: 'assistant', message: { content: 'hi' } });
    expect(await readToolEventsSince(transcriptOf(lines(text)), 0, PLACE)).toEqual({ events: [], nextOffset: Buffer.byteLength(lines(text)) });
  });

  it('starts at the offset it is given', async () => {
    const first = `${toolUse('Bash', { command: 'ls' })}\n`;
    const text = first + lines(toolUse('Bash', { command: 'pwd' }));
    expect(await readToolEventsSince(transcriptOf(text), Buffer.byteLength(first), PLACE)).toEqual({ events: [{ kind: 'command', command: 'pwd' }], nextOffset: Buffer.byteLength(text) });
  });

  // Claude Code may still be writing the last line when Stop runs.
  it('leaves a last line without a newline for the next read', async () => {
    const done = lines(toolUse('Bash', { command: 'ls' }));
    expect(await readToolEventsSince(transcriptOf(`${done}${toolUse('Bash', { command: 'pwd' }).slice(0, 20)}`), 0, PLACE)).toEqual({
      events: [{ kind: 'command', command: 'ls' }],
      nextOffset: Buffer.byteLength(done),
    });
  });

  it('waits while the first line is still being written', async () => {
    expect(await readToolEventsSince(transcriptOf(toolUse('Bash', { command: 'ls' }).slice(0, 20)), 0, PLACE)).toEqual({ events: [], nextOffset: 0 });
  });

  it('skips a broken line and reads the next', async () => {
    const text = lines('{"type":"assistant",', toolUse('Bash', { command: 'ls' }));
    expect((await readToolEventsSince(transcriptOf(text), 0, PLACE)).events).toEqual([{ kind: 'command', command: 'ls' }]);
  });

  it('counts the offset in bytes, not characters', async () => {
    const text = lines(toolUse('Bash', { command: 'echo こんにちは' }));
    expect((await readToolEventsSince(transcriptOf(text), 0, PLACE)).nextOffset).toBe(Buffer.byteLength(text));
  });

  it('reads at most MAX_READ_BYTES and leaves the rest for the next read', async () => {
    const line = `${toolUse('Bash', { command: 'x'.repeat(1000) })}\n`;
    const count = Math.ceil(MAX_READ_BYTES / Buffer.byteLength(line)) + 2;
    const read = await readToolEventsSince(transcriptOf(line.repeat(count)), 0, PLACE);
    expect(read.nextOffset).toBeLessThanOrEqual(MAX_READ_BYTES);
    expect(read.nextOffset % Buffer.byteLength(line)).toBe(0);
    expect(read.events).toHaveLength(read.nextOffset / Buffer.byteLength(line));
  });

  // Otherwise one huge record would hold the cursor in place for good.
  it('moves past a line longer than MAX_READ_BYTES', async () => {
    const huge = `${'x'.repeat(MAX_READ_BYTES + 10)}\n`;
    expect((await readToolEventsSince(transcriptOf(huge), 0, PLACE)).nextOffset).toBe(MAX_READ_BYTES);
  });

  it('reads nothing from a missing transcript', async () => {
    expect(await readToolEventsSince(join(tmpdir(), 'bot2ch-no-such-transcript.jsonl'), 0, PLACE)).toEqual({ events: [], nextOffset: 0 });
  });

  it('reads nothing at the end of the file and keeps the offset', async () => {
    const text = lines(toolUse('Bash', { command: 'ls' }));
    expect(await readToolEventsSince(transcriptOf(text), Buffer.byteLength(text), PLACE)).toEqual({ events: [], nextOffset: Buffer.byteLength(text) });
  });

  it('reads nothing from a path that is a directory', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bot2ch-transcript-'));
    dirs.push(dir);
    expect(await readToolEventsSince(dir, 0, PLACE)).toEqual({ events: [], nextOffset: 0 });
  });

  // A shorter file than the cursor is a new transcript at the same path.
  it('starts over when the offset is past the end of the file', async () => {
    const text = lines(toolUse('Bash', { command: 'ls' }));
    expect(await readToolEventsSince(transcriptOf(text), Buffer.byteLength(text) + 100, PLACE)).toEqual({ events: [], nextOffset: 0 });
  });
});
