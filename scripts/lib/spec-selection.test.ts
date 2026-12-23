import { describe, expect, it } from 'vitest';
import { specsToRun, type SpecSource } from './spec-selection';

const spec = (name: string, ...lines: readonly string[]): SpecSource => ({ path: `specs/${name}.qnt`, text: [`module ${name} {`, ...lines, '}'].join('\n') });

const SOURCES: readonly SpecSource[] = [
  spec('base'),
  spec('middle', '  import base.* from "./base"'),
  spec('top', '  import middle(N = 3) as M from "./middle"'),
  spec('loop_a', '  import loop_b.* from "./loop_b"'),
  spec('loop_b', '  import loop_a.* from "./loop_a"'),
  spec('alone', '  import inner.*', '  val words = "./base"'),
];

const ALL = SOURCES.map((source) => source.path);

describe('specsToRun: the specs whose outcome the changed paths can alter', () => {
  it.each<{ name: string; changed: readonly string[]; expected: readonly string[] }>([
    { name: 'nothing', changed: [], expected: [] },
    { name: 'no spec', changed: ['apps/web/src/a.ts', 'specs/README.md'], expected: [] },
    { name: 'a spec nobody imports', changed: ['specs/alone.qnt'], expected: ['specs/alone.qnt'] },
    { name: 'two specs, in the order of the files', changed: ['specs/top.qnt', 'specs/alone.qnt'], expected: ['specs/top.qnt', 'specs/alone.qnt'] },
    { name: 'a spec others import, directly or through another one', changed: ['specs/base.qnt'], expected: ['specs/base.qnt', 'specs/middle.qnt', 'specs/top.qnt'] },
    { name: 'the middle of a chain, without what it imports itself', changed: ['specs/middle.qnt'], expected: ['specs/middle.qnt', 'specs/top.qnt'] },
    { name: 'specs that import each other', changed: ['specs/loop_a.qnt'], expected: ['specs/loop_a.qnt', 'specs/loop_b.qnt'] },
    { name: 'a deleted spec', changed: ['specs/gone.qnt'], expected: [] },
    { name: 'the script that runs the specs', changed: ['scripts/spec-run.ts'], expected: ALL },
    { name: 'the parser of their commands', changed: ['scripts/lib/spec-commands.ts', 'specs/alone.qnt'], expected: ALL },
    { name: 'the tool versions, quint among them', changed: ['mise.toml'], expected: ALL },
  ])('$name', ({ changed, expected }) => {
    expect(specsToRun(changed, SOURCES)).toEqual(expected);
  });

  it.each([
    ['without ./', 'import base.* from "base"'],
    ['without a space', 'import base.* from"./base"'],
    ['through a parent directory', 'import base.* from "../specs/base"'],
    ['an instance over several lines', 'import base(\n    N = 3\n  ).* from "./base"'],
    ['an instance with a string', 'import base(MODE = "x").* from "./base"'],
    ['from on the next line', 'import base.*\n  from "./base"'],
    ['not first on its line', 'val a = 1 import base.* from "./base"'],
    ['an export', 'export base.* from "./base"'],
  ])('finds an import written %s', (_name, line) => {
    expect(specsToRun(['specs/base.qnt'], [spec('importer', line)])).toEqual(['specs/importer.qnt']);
  });

  it('runs the specs that still import a deleted one: they no longer load', () => {
    expect(specsToRun(['specs/gone.qnt'], [spec('orphan', '  import gone.* from "./gone"')])).toEqual(['specs/orphan.qnt']);
  });
});
