import { describe, expect, it } from 'vitest';
import {
  alreadyPassed,
  callers,
  isBusy,
  isStillCalledBy,
  lockCommand,
  passReceipt,
  readProcesses,
  shipRefusal,
  shipTarget,
  tryLockCommand,
  type LockTool,
  type ShipFacts,
  type ShipTarget,
} from './ship';

const HEAD = 'a'.repeat(40);
const BASE = 'b'.repeat(40);

describe('alreadyPassed: whether ship ran the gates on exactly this commit and base', () => {
  it('accepts the receipt of the same commit and base', () => {
    expect(alreadyPassed(passReceipt(HEAD, BASE), HEAD, BASE)).toBe(true);
  });

  it.each([
    { name: 'no receipt', receipt: undefined, head: HEAD, base: BASE },
    { name: 'an empty receipt', receipt: '', head: HEAD, base: BASE },
    { name: 'another commit', receipt: passReceipt(HEAD, BASE), head: BASE, base: BASE },
    { name: 'another base', receipt: passReceipt(HEAD, BASE), head: HEAD, base: HEAD },
    { name: 'no base to compare with', receipt: passReceipt(HEAD, ''), head: HEAD, base: '' },
  ])('refuses $name', ({ receipt, head, base }) => {
    expect(alreadyPassed(receipt, head, base)).toBe(false);
  });
});

describe('shipRefusal: what stops a ship before the gates', () => {
  const ready: ShipFacts = { target: 'feat/x', dirty: false, hasMain: true, hasTarget: true };

  it('lets a clean branch that has main and its remote branch through', () => {
    expect(shipRefusal(ready)).toBeUndefined();
  });

  it.each<{ name: string; facts: ShipFacts; says: string }>([
    { name: 'a detached HEAD without a target', facts: { ...ready, target: '' }, says: 'pnpm ship <branch>' },
    { name: 'uncommitted changes', facts: { ...ready, dirty: true }, says: 'Commit' },
    { name: 'a branch without the latest main', facts: { ...ready, hasMain: false }, says: 'git merge origin/main' },
    { name: 'a remote branch with commits missing here', facts: { ...ready, hasTarget: false }, says: 'origin/feat/x has commits' },
    { name: 'the same, naming the way out for a branch deleted there', facts: { ...ready, hasTarget: false }, says: 'git fetch --prune origin' },
  ])('stops $name', ({ facts, says }) => {
    expect(shipRefusal(facts)).toContain(says);
  });
});

describe('lock commands', () => {
  it('runs a command under the lock, keeping the lock file and the lock out of what the command leaves behind', () => {
    expect(lockCommand('lockf', '/x/ship.lock', ['node', 'a.ts'])).toEqual(['lockf', '-k', '/x/ship.lock', 'node', 'a.ts']);
    expect(lockCommand('flock', '/x/ship.lock', ['node', 'a.ts'])).toEqual(['flock', '-o', '/x/ship.lock', 'node', 'a.ts']);
  });

  it('asks whether the lock is free without waiting', () => {
    expect(tryLockCommand('lockf', '/x/ship.lock')).toEqual(['lockf', '-s', '-t', '0', '-k', '/x/ship.lock', 'true']);
    expect(tryLockCommand('flock', '/x/ship.lock')).toEqual(['flock', '-n', '/x/ship.lock', 'true']);
  });

  it.each<{ tool: LockTool; status: number | null; busy: boolean }>([
    { tool: 'lockf', status: 75, busy: true },
    { tool: 'lockf', status: 73, busy: false },
    { tool: 'lockf', status: 1, busy: false },
    { tool: 'flock', status: 1, busy: true },
    { tool: 'flock', status: 75, busy: false },
    { tool: 'flock', status: null, busy: false },
  ])('$tool exit $status means busy: $busy', ({ tool, status, busy }) => {
    expect(isBusy(tool, status)).toBe(busy);
  });
});

describe('shipTarget: the branch named on the command line', () => {
  it.each<{ args: readonly string[]; expected: ShipTarget }>([
    { args: [], expected: { kind: 'current' } },
    { args: ['main'], expected: { kind: 'named', branch: 'main' } },
    { args: ['feat/x'], expected: { kind: 'named', branch: 'feat/x' } },
    { args: ['my-origin/x'], expected: { kind: 'named', branch: 'my-origin/x' } },
    { args: ['--', 'main'], expected: { kind: 'named', branch: 'main' } },
    { args: ['--'], expected: { kind: 'current' } },
    { args: ['origin', 'main'], expected: { kind: 'usage' } },
    { args: ['main', 'feat/x'], expected: { kind: 'usage' } },
    { args: ['origin'], expected: { kind: 'usage' } },
    { args: ['origins'], expected: { kind: 'named', branch: 'origins' } },
    { args: ['origin/main'], expected: { kind: 'usage' } },
    { args: ['refs/heads/main'], expected: { kind: 'usage' } },
    { args: ['--help'], expected: { kind: 'usage' } },
    { args: [''], expected: { kind: 'usage' } },
  ])('$args -> $expected.kind', ({ args, expected }) => {
    expect(shipTarget(args)).toEqual(expected);
  });
});

describe('callers: the processes that must still be there when ship pushes', () => {
  const table = [
    { pid: 1, ppid: 0, command: 'launchd' },
    { pid: 10, ppid: 1, command: '-zsh' },
    { pid: 20, ppid: 10, command: 'pnpm ship' },
    { pid: 30, ppid: 20, command: 'node tsx scripts/ship.ts' },
    { pid: 40, ppid: 30, command: 'lockf -k ship.lock node scripts/ship.ts --locked' },
    { pid: 50, ppid: 40, command: 'node scripts/ship.ts --locked' },
    { pid: 60, ppid: 1, command: 'pnpm ship' },
  ];

  it('lists this process and its ancestors up to the pnpm that started ship', () => {
    expect(callers(table, 50)).toEqual([50, 40, 30, 20]);
  });

  it('ends where a killed ancestor cut the line', () => {
    expect(
      callers(
        table.map((entry) => (entry.pid === 40 ? { ...entry, ppid: 1 } : entry)),
        50,
      ),
    ).toEqual([50, 40]);
  });

  it('is empty for a process that is not there', () => {
    expect(callers(table, 99)).toEqual([]);
  });

  it.each<{ name: string; chain: readonly number[]; expected: boolean }>([
    { name: 'the callers from before the wait still end the line', chain: [51, 50, 40, 30, 20], expected: true },
    { name: 'the lock tool or anything above it was killed', chain: [50, 40], expected: false },
    { name: 'the last caller is another one', chain: [50, 40, 30, 21], expected: false },
    { name: 'ps does not show this process', chain: [], expected: false },
  ])('isStillCalledBy: $expected when $name', ({ chain, expected }) => {
    expect(isStillCalledBy(chain, [30, 20])).toBe(expected);
  });

  it('isStillCalledBy: false when nothing was recorded, which proves nothing', () => {
    expect(isStillCalledBy([50, 40], [])).toBe(false);
    expect(isStillCalledBy([], [])).toBe(false);
  });

  it('reads the output of ps', () => {
    expect(readProcesses('    1     0 /sbin/launchd\nps: 7 8 odd\n  123    45 node a.ts --b c\n\n')).toEqual([
      { pid: 1, ppid: 0, command: '/sbin/launchd' },
      { pid: 123, ppid: 45, command: 'node a.ts --b c' },
    ]);
  });
});
