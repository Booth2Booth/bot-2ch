import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

const readRoot = async (name: string): Promise<string> => readFile(new URL(`../${name}`, import.meta.url), 'utf8');

describe('workspace tooling', () => {
  it('resolves modules for a bundler (Workers + Vite), not Node', async () => {
    const base: unknown = JSON.parse(await readRoot('tsconfig.base.json'));
    expect(base).toMatchObject({ compilerOptions: { moduleResolution: 'Bundler', verbatimModuleSyntax: true, noEmit: true } });
  });

  it('includes apps/* and packages/* in the pnpm workspace', async () => {
    const workspace = await readRoot('pnpm-workspace.yaml');
    expect(workspace).toContain("- 'apps/*'");
    expect(workspace).toContain("- 'packages/*'");
  });
});
