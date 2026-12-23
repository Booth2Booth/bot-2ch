// Which specs the push gate runs: the changed ones, and every spec that imports one of them.

export type SpecSource = { readonly path: string; readonly text: string };

/** `import m.* from "./file"` and `export … from`, at the start of a line; quint resolves the name next to the importing file. */
const FROM = /^[ \t]*(?:import|export)\b[^\n"]*\bfrom[ \t]+"\.\/([^"]+?)(?:\.qnt)?"/gm;

const importsOf = (source: SpecSource): readonly string[] => [...source.text.matchAll(FROM)].map(([, name]) => `specs/${name}.qnt`);

export const specsToRun = (changed: readonly string[], sources: readonly SpecSource[]): readonly string[] => {
  const reached = new Set(changed.filter((path) => path.endsWith('.qnt')));
  // A spec added here is visited later by the same loop, so the importers of an importer are found too.
  for (const path of reached) {
    for (const source of sources) if (importsOf(source).includes(path)) reached.add(source.path);
  }
  return sources.map((source) => source.path).filter((path) => reached.has(path));
};
