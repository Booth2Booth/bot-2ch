// Regenerates docs/mcp-tools.md from the tools/list snapshot (apps/web/src/server/mcp/__snapshots__,
// kept equal to the tool definitions by tools-list.test.ts; refresh it with vitest -u first).
//   pnpm docs:tools           rewrite docs/mcp-tools.md
//   pnpm docs:tools --check   exit 1 when docs/mcp-tools.md is stale
import { readFile, writeFile } from 'node:fs/promises';
import tools from '../apps/web/src/server/mcp/__snapshots__/tools-list.json' with { type: 'json' };
import { renderToolReference, replaceBetweenMarkers } from './lib/tool-reference';

const REFERENCE = new URL('../docs/mcp-tools.md', import.meta.url);

const current = await readFile(REFERENCE, 'utf8');
const replacement = replaceBetweenMarkers(current, renderToolReference(tools));

switch (replacement.kind) {
  case 'missing-markers': {
    console.error('docs/mcp-tools.md has no mcp-tools:start / mcp-tools:end markers (in that order).');
    process.exit(1);
    break;
  }
  case 'replaced': {
    if (replacement.document === current) {
      console.warn('docs/mcp-tools.md is up to date.');
    } else if (process.argv.includes('--check')) {
      console.error('docs/mcp-tools.md is stale: run `pnpm docs:tools`.');
      process.exit(1);
    } else {
      await writeFile(REFERENCE, replacement.document);
      console.warn('docs/mcp-tools.md updated.');
    }
    break;
  }
  default: {
    const unreachable: never = replacement;
    throw new Error(`unknown replacement ${JSON.stringify(unreachable)}`);
  }
}
