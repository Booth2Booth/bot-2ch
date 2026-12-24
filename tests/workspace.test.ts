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

  // The tests load the parser's development build; the Worker and the browser get the other one.
  it.each([
    ['micromark', ['lib/create-tokenizer.js', 'lib/initialize/document.js']],
    ['micromark-util-subtokenize', ['index.js']],
  ])('patches both builds of %s', async (name, files) => {
    const patch = await readRoot(`patches/${name}.patch`);
    const patched = Array.from(patch.matchAll(/^\+\+\+ b\/(.*)$/gm), ([, file]) => file);
    expect(new Set(patched)).toEqual(new Set([...files.map((file) => `dev/${file}`), ...files]));
  });
});
