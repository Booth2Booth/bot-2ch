import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import tools from '../apps/web/src/server/mcp/__snapshots__/tools-list.json' with { type: 'json' };
import { renderToolReference, replaceBetweenMarkers } from './lib/tool-reference';

// docs/mcp-tools.md is generated from the reviewed tools/list snapshot, which tools-list.test.ts keeps
// equal to the live tool definitions.
describe('MCP tool reference (docs/mcp-tools.md)', () => {
  it('matches the tool definitions (run `pnpm docs:tools` after changing a tool)', async () => {
    const reference = await readFile(new URL('../docs/mcp-tools.md', import.meta.url), 'utf8');
    const block = renderToolReference(tools);
    expect(replaceBetweenMarkers(reference, block)).toEqual({ kind: 'replaced', document: reference });
  });
});
