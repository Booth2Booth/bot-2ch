import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

type Handler = { readonly type: string; readonly command: string; readonly args?: readonly string[] };
type HooksFile = { readonly hooks: Readonly<Record<string, readonly { readonly hooks: readonly Handler[] }[]>> };
type Manifest = { readonly name: string; readonly version: string; readonly description: string; readonly hooks?: unknown };

const readJSON = <T>(...path: string[]): T => JSON.parse(readFileSync(join(PLUGIN_ROOT, ...path), 'utf8')) as T;

const handlersOf = (file: HooksFile): readonly Handler[] => Object.values(file.hooks).flatMap((groups) => groups.flatMap((group) => group.hooks));

const dirs: string[] = [];
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }));
});

describe('hooks/hooks.json (Claude Code)', () => {
  const file = readJSON<HooksFile>('hooks', 'hooks.json');

  // Claude Code learns edits and commands from the transcript at Stop, so it starts no process per tool call.
  it('hooks SessionStart, UserPromptSubmit and Stop only', () => {
    expect(Object.keys(file.hooks).toSorted()).toEqual(['SessionStart', 'Stop', 'UserPromptSubmit']);
  });

  // The exec form starts node with no shell in between: one process fewer per event, and no bash window on Windows.
  it.each(handlersOf(file))('runs hook.ts through node in exec form: %o', (handler) => {
    expect(handler).toMatchObject({ type: 'command', command: 'node', args: ['${CLAUDE_PLUGIN_ROOT}/scripts/hook.ts'] });
  });
});

describe('hooks/codex.json (Codex)', () => {
  const file = readJSON<HooksFile>('hooks', 'codex.json');
  const commands = handlersOf(file).map((handler) => handler.command);

  // Codex keeps PostToolUse: its transcript holds tool calls as code, which this plugin does not parse.
  it('hooks all four events', () => {
    expect(Object.keys(file.hooks).toSorted()).toEqual(['PostToolUse', 'SessionStart', 'Stop', 'UserPromptSubmit']);
  });

  // Codex runs a command hook with sh -c; without node on PATH the hook must still exit 0, silently.
  it.each(commands)('exits 0 and prints nothing without node: %s', (command) => {
    const empty = mkdtempSync(join(tmpdir(), 'bot2ch-nonode-'));
    dirs.push(empty);
    const run = spawnSync('/bin/sh', ['-c', command], { env: { PATH: empty, PLUGIN_ROOT, CLAUDE_PLUGIN_ROOT: PLUGIN_ROOT }, input: '', encoding: 'utf8' });
    expect({ status: run.status, stdout: run.stdout, stderr: run.stderr }).toEqual({ status: 0, stdout: '', stderr: '' });
  });
});

describe('plugin manifests', () => {
  const claude = readJSON<Manifest>('.claude-plugin', 'plugin.json');
  const codex = readJSON<Manifest>('.codex-plugin', 'plugin.json');

  // An explicit hooks in Codex's manifest replaces hooks/hooks.json, so Codex never reads the Claude Code hooks.
  it('points Codex at hooks/codex.json', () => {
    expect(codex.hooks).toBe('./hooks/codex.json');
  });

  it('names the same plugin, version and description for both agents', () => {
    expect({ name: codex.name, version: codex.version, description: codex.description }).toEqual({ name: claude.name, version: claude.version, description: claude.description });
  });

  // A Codex without .codex-plugin support falls back to .claude-plugin/plugin.json and would read its hooks.
  it('declares no hooks in the Claude Code manifest', () => {
    expect(claude).not.toHaveProperty('hooks');
  });
});
