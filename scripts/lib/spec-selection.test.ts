import { describe, expect, it } from 'vitest';
import { specsToRun, type SpecSource } from './spec-selection';

const spec = (name: string, ...lines: readonly string[]): SpecSource => ({ path: `specs/${name}.qnt`, text: [`module ${name} {`, ...lines, '}'].join('\n') });

const SOURCES: readonly SpecSource[] = [
  spec('base'),
  spec('middle', '  import base.* from "./base"'),
  spec('top', '  import middle(N = 3) as M from "./middle"'),
  spec('exporter', '  export base.* from "./base.qnt"'),
  spec('loop_a', '  import loop_b.* from "./loop_b"'),
  spec('loop_b', '  import loop_a.* from "./loop_a"'),
  spec('alone', '  // import base.* from "./base"', '  import inner.*', '  val words = "from ./base"'),
];

describe('specsToRun: the specs whose outcome the changed paths can alter', () => {
  it.each<{ name: string; changed: readonly string[]; expected: readonly string[] }>([
    { name: 'nothing', changed: [], expected: [] },
    { name: 'no spec', changed: ['apps/web/src/a.ts', 'specs/README.md'], expected: [] },
    { name: 'a spec nobody imports', changed: ['specs/alone.qnt'], expected: ['specs/alone.qnt'] },
    { name: 'two specs, in the order of the files', changed: ['specs/top.qnt', 'specs/alone.qnt'], expected: ['specs/top.qnt', 'specs/alone.qnt'] },
    { name: 'a spec others import, directly or through another one', changed: ['specs/base.qnt'], expected: ['specs/base.qnt', 'specs/middle.qnt', 'specs/top.qnt', 'specs/exporter.qnt'] },
    { name: 'the middle of a chain, without what it imports itself', changed: ['specs/middle.qnt'], expected: ['specs/middle.qnt', 'specs/top.qnt'] },
    { name: 'specs that import each other', changed: ['specs/loop_a.qnt'], expected: ['specs/loop_a.qnt', 'specs/loop_b.qnt'] },
    { name: 'a deleted spec', changed: ['specs/gone.qnt'], expected: [] },
  ])('$name', ({ changed, expected }) => {
    expect(specsToRun(changed, SOURCES)).toEqual(expected);
  });

  it('runs the specs that still import a deleted one: they no longer load', () => {
    expect(specsToRun(['specs/gone.qnt'], [spec('orphan', '  import gone.* from "./gone"')])).toEqual(['specs/orphan.qnt']);
  });
});
