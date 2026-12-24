import { describe, expect, it } from 'vitest';

import { checkUIFences } from '../packages/domain/src/ui-spec/validate.ts';
import { renderDigest, type DigestMeta } from '../plugins/bot-2ch-memory/scripts/digest.ts';
import type { SpoolEvent } from '../plugins/bot-2ch-memory/scripts/events.ts';

// The memory plugin cannot import the domain at run time, so its posts are checked here with the board's own validator.
// A ui fence of its own would make the board store the text twice (search_text), so there is none.

const meta: DigestMeta = { sessionID: 's1', agent: 'claude-code', model: 'opus', home: '/home/u' };
const prompt = (text: string): SpoolEvent => ({ kind: 'prompt', text });
const edit = (path: string): SpoolEvent => ({ kind: 'edit', path });
const command = (c: string): SpoolEvent => ({ kind: 'command', command: c });
const last = (text: string): SpoolEvent => ({ kind: 'last', text });

const fencesOf = (events: readonly SpoolEvent[]): number =>
  checkUIFences(renderDigest(events, meta) ?? '').match(
    (fences) => fences.length,
    (error) => {
      throw error;
    },
  );

describe('memory digest: the board accepts it and finds no ui fence', () => {
  it.each([
    ['ordinary work', [prompt('fix'), edit('a.ts'), command('pnpm test'), last('done')]],
    ['only edits', [edit('a.ts')]],
    ['a command and its answer', [command('ls'), last('done')]],
    ['hostile paths and commands', [edit('a"b\\c.ts'), command('echo ```ui'), command('mysql --password="abc'), command('a\n```\nb'), command(`curl -H "Authorization: Bearer ${'x'.repeat(30)}"`)]],
    ['the most paths and commands, each long', [...Array.from({ length: 25 }, (_, i) => edit(`${i}${'p'.repeat(400)}`)), ...Array.from({ length: 12 }, (_, i) => command(`${i}${'c'.repeat(199)}`))]],
    ['a path past the length cap', [edit('p'.repeat(4100))]],
    ['a 結果 that leaves a code block open', [prompt('x'), edit('a.ts'), last('see\n````ts\nconst a = 1\n```')]],
    ['a 結果 cut inside a ui block', [prompt('x'), edit('a.ts'), last('see\n\n```ui\n{"root":"a","elem')]],
    ['a 結果 cut inside a ui block, after a code block on a list marker', [prompt('x'), last('a:\n\n- ```sh\n  ls\n  ```\n\n```ui\n{"root":"a","el')]],
    ['a 依頼 cut inside a ui block, before a 結果 with a code block', [prompt('draw\n```ui\n{"root":"a","elem'), last('see\n```ts\na\n```\ndone')]],
  ])('%s', (_name, events) => {
    expect(fencesOf(events)).toBe(0);
  });
});
