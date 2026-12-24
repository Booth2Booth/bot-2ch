import { describe, expect, it } from 'vitest';

import { checkoutEventsOf, editPathOf, placeOf, promptEventsOf, toolCallEventsOf, turnRecordOf } from './mod-events.ts';

const place = placeOf('/work/repo', '/home/u', {});
const token = 'ghp_' + 'a'.repeat(36);

describe('promptEventsOf', () => {
  it('records what the person typed, with the home directory as ~ and secrets redacted', () => {
    expect(promptEventsOf({ text: `fix /home/u/notes.md with ${token}` }, place)).toEqual([{ kind: 'prompt', text: 'fix ~/notes.md with [redacted]' }]);
  });

  it('cuts a long prompt at 500 characters', () => {
    expect(promptEventsOf({ text: 'p'.repeat(600) }, place)).toEqual([{ kind: 'prompt', text: 'p'.repeat(500) }]);
  });

  it('records nothing for a prompt the person did not type', () => {
    expect(promptEventsOf({ text: 'a task finished', isMeta: true }, place)).toEqual([]);
  });

  it('records nothing for a task notification, which comes without isMeta', () => {
    expect(promptEventsOf({ text: '<task-notification>\n<task-id>b1</task-id>\n</task-notification>' }, place)).toEqual([]);
  });

  it('records nothing for a slash command', () => {
    expect(promptEventsOf({ text: '/bot-2ch-memory:login', command: { name: 'bot-2ch-memory:login' } }, place)).toEqual([]);
  });

  it('records nothing for a blank prompt', () => {
    expect(promptEventsOf({ text: ' \n ' }, place)).toEqual([]);
  });
});

describe('toolCallEventsOf', () => {
  it.each([
    [{ tool: 'Edit', tool_use_id: 't', file_path: '/work/repo/src/a.ts', old_string: 'a', new_string: 'b' }, 'src/a.ts'],
    [{ tool: 'Write', tool_use_id: 't', file_path: '/work/repo/README.md', content: '' }, 'README.md'],
    [{ tool: 'MultiEdit', tool_use_id: 't', file_path: '/work/repo/src/b.ts', edits: [] }, 'src/b.ts'],
    [{ tool: 'NotebookEdit', tool_use_id: 't', notebook_path: '/work/repo/n.ipynb', new_source: '' }, 'n.ipynb'],
    [{ tool: 'Edit', tool_use_id: 't', file_path: '/home/u/.zshrc' }, '~/.zshrc'],
  ])('records %o as an edit of %s', (call, path) => {
    expect(toolCallEventsOf(call, place)).toEqual([{ kind: 'edit', path }]);
  });

  it('writes a Windows path with /', () => {
    expect(toolCallEventsOf({ tool: 'Edit', file_path: 'C:\\Users\\u\\repo\\src\\a.ts' }, placeOf('C:/Users/u/repo', 'C:\\Users\\u', {}))).toEqual([{ kind: 'edit', path: 'src/a.ts' }]);
  });

  it('records a Bash call as its command, redacted', () => {
    expect(toolCallEventsOf({ tool: 'Bash', tool_use_id: 't', command: `curl -H ${token} x`, description: 'call' }, place)).toEqual([{ kind: 'command', command: 'curl -H [redacted] x' }]);
  });

  it('records any other tool by its name', () => {
    expect(toolCallEventsOf({ tool: 'Read', tool_use_id: 't', file_path: '/work/repo/a.ts' }, place)).toEqual([{ kind: 'tool', name: 'Read' }]);
    expect(toolCallEventsOf({ tool: 'Bash', command: '  ' }, place)).toEqual([{ kind: 'tool', name: 'Bash' }]);
  });

  it('places a path written through a symlink by the real path it was resolved to', () => {
    const linked = placeOf('/private/work/repo', '/home/u', { '/work/repo/src/a.ts': '/private/work/repo/src/a.ts' });
    expect(toolCallEventsOf({ tool: 'Edit', file_path: '/work/repo/src/a.ts' }, linked)).toEqual([{ kind: 'edit', path: 'src/a.ts' }]);
    expect(toolCallEventsOf({ tool: 'Edit', file_path: '/work/other/b.ts' }, linked)).toEqual([{ kind: 'edit', path: '…/b.ts' }]);
  });
});

describe('editPathOf', () => {
  it.each([
    [{ tool: 'Edit', file_path: '/r/a.ts' }, '/r/a.ts'],
    [{ tool: 'Write', file_path: '/r/b.ts' }, '/r/b.ts'],
    [{ tool: 'MultiEdit', file_path: '/r/c.ts' }, '/r/c.ts'],
    [{ tool: 'NotebookEdit', notebook_path: '/r/n.ipynb' }, '/r/n.ipynb'],
    [{ tool: 'Edit', file_path: '' }, null],
    [{ tool: 'Edit' }, null],
    [{ tool: 'Read', file_path: '/r/a.ts' }, null],
    [{ tool: 'Bash', command: 'ls' }, null],
  ])('reads the path %o edits as %s', (call, path) => {
    expect(editPathOf(call)).toBe(path);
  });
});

describe('turnRecordOf', () => {
  it('records the answer and the model of a main-loop turn', () => {
    expect(turnRecordOf({ answer: `done in /home/u/repo ${token}`, usage: { model: 'claude-opus-5-5' } }, place)).toEqual({
      events: [{ kind: 'last', text: 'done in ~/repo [redacted]' }],
      model: 'claude-opus-5-5',
    });
  });

  it('cuts a long answer at 1500 characters', () => {
    expect(turnRecordOf({ answer: 'a'.repeat(2000) }, place)?.events).toEqual([{ kind: 'last', text: 'a'.repeat(1500) }]);
  });

  it('knows no model when the turn counted no usage (an interrupt, an API error)', () => {
    expect(turnRecordOf({ answer: 'stopped' }, place)).toEqual({ events: [{ kind: 'last', text: 'stopped' }], model: null });
  });

  it('records no answer for a turn that showed none, and keeps its model', () => {
    expect(turnRecordOf({ answer: '', usage: { model: 'm' } }, place)).toEqual({ events: [], model: 'm' });
  });

  it('records nothing for a subagent turn: its tool calls are already in the turn', () => {
    expect(turnRecordOf({ answer: 'report', agentId: 'a1', usage: { model: 'm' } }, place)).toBeNull();
  });
});

describe('checkoutEventsOf', () => {
  const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';
  const detected = { vcs: 'git', root: '/work/repo', mainRoot: null, revision: SHA, branch: 'trunk', remote: null };

  it('reads the branch and the commit from vcs.detect', () => {
    expect(checkoutEventsOf(detected)).toEqual([{ kind: 'checkout', branch: 'trunk', sha: SHA }]);
  });

  it('keeps a detached HEAD as a checkout without a branch', () => {
    expect(checkoutEventsOf({ ...detected, branch: null })).toEqual([{ kind: 'checkout', branch: null, sha: SHA }]);
  });

  it.each([
    ['no checkout', null],
    ['another version control system', { ...detected, vcs: 'hg' }],
    ['no commit yet', { ...detected, revision: null }],
    ['a revision that is not a git sha', { ...detected, revision: 'tip' }],
  ])('adds nothing for %s', (_name, value) => {
    expect(checkoutEventsOf(value)).toEqual([]);
  });
});
