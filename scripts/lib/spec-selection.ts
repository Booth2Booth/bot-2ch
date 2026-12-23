// Which specs the push gate runs: the changed ones, and every spec that imports one of them.
import { posix } from 'node:path';

export type SpecSource = { readonly path: string; readonly text: string };

/** What every outcome depends on: how the commands are read and run, and the quint version. */
const RUNNER: ReadonlySet<string> = new Set(['scripts/spec-run.ts', 'scripts/lib/spec-commands.ts', 'mise.toml']);

export const isSpecRunner = (path: string): boolean => RUNNER.has(path);

/** The file an import names, wherever it is written. A match in a comment only runs one spec more. */
const FROM = /\bfrom\s*"([^"]+)"/g;

/** quint resolves the name next to the importing file and appends the extension. */
const importsOf = (source: SpecSource): readonly string[] => [...source.text.matchAll(FROM)].map(([, name]) => posix.join(posix.dirname(source.path), `${name}.qnt`));

export const specsToRun = (changed: readonly string[], sources: readonly SpecSource[]): readonly string[] => {
  const paths = sources.map((source) => source.path);
  if (changed.some(isSpecRunner)) return paths;
  const reached = new Set(changed);
  // A spec added here is visited later by the same loop, so the importers of an importer are found too.
  for (const path of reached) {
    for (const source of sources) if (importsOf(source).includes(path)) reached.add(source.path);
  }
  return paths.filter((path) => reached.has(path));
};
