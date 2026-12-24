import { chainOf, clip, overlaps } from './geometry';
import type { Box, GraphInput, GraphLayout, Point } from './graph-layout';

/** Between the end of a title and the line it gave way to. */
const GAP = 2;
/** How far a widened frame stays inside the frame around it, and clear of its neighbours. */
const INSET = 8;
const ROOM = 4;

const segmentsOf = ({ edges }: GraphLayout): readonly (readonly [Point, Point])[] => edges.flatMap(({ points }) => points.slice(1).map((to, at) => [points[at] ?? to, to] as const));

/** Where the frames of a group and of the groups around it have to start, for its title to start at `x`. */
const startsFor = ({ groups }: GraphLayout, chain: readonly number[], x: number): ReadonlyMap<number, number> => {
  const starts = new Map<number, number>();
  let next = x;
  for (const index of chain) {
    const at = Math.min(groups[index]?.x ?? next, next);
    starts.set(index, at);
    next = at - INSET;
  }
  return starts;
};

/** Whether nothing stands where the frames would grow. */
const isFree = (layout: GraphLayout, starts: ReadonlyMap<number, number>): boolean => {
  const strips = [...starts].flatMap(([index, x]): readonly Box[] => {
    const frame = layout.groups[index];
    return frame === undefined || x >= frame.x ? [] : [{ x: x - ROOM, y: frame.y, width: frame.x - x + ROOM, height: frame.height }];
  });
  const boxes = [...layout.nodes, ...layout.groups.filter((_, index) => !starts.has(index)), ...layout.edges.flatMap(({ label }) => (label === undefined ? [] : [label]))];
  const lines = segmentsOf(layout);
  return strips.every((strip) => !boxes.some((box) => overlaps(box, strip)) && !lines.some(([from, to]) => clip(from, to, strip) !== undefined));
};

const widen = (input: GraphInput, layout: GraphLayout, index: number): GraphLayout => {
  const frame = layout.groups[index];
  const size = input.groups[index];
  if (frame === undefined || size === undefined) return layout;

  const title = { x: frame.x, y: frame.y, width: size.titleWidth, height: size.titleHeight };
  const crossed = segmentsOf(layout).flatMap(([from, to]) => clip(from, to, title)?.map(({ x }) => x) ?? []);
  if (crossed.length === 0) return layout;
  // `clip` looks a pixel inside the title, so the line itself is at most that much further left.
  const x = Math.min(...crossed) - 1 - GAP - size.titleWidth;
  if (frame.x - x > size.titleWidth) return layout;

  const starts = startsFor(layout, chainOf(input.groups, index), x);
  if (!isFree(layout, starts)) return layout;
  const groups = layout.groups.map((box, at) => {
    const start = starts.get(at) ?? box.x;
    return { ...box, x: start, width: box.width + box.x - start };
  });
  return { ...layout, groups };
};

/**
 * Where a line runs through a group's title, grows the frame to the left so the title ends before the line.
 * A title with no room for that stays crossed: a detour would read worse than a line behind the title's halo.
 */
export const widenFrames = (input: GraphInput, layout: GraphLayout): GraphLayout => input.groups.reduce((done, _, index) => widen(input, done, index), layout);
