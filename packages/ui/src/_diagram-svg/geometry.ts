import type { Box, Point } from './graph-layout';

/** How far apart two coordinates may be and still count as the same. */
export const EPSILON = 0.001;

export const centreOf = ({ x, y, width, height }: Box): Point => ({ x: x + width / 2, y: y + height / 2 });

export const clamp = (value: number, min: number, max: number): number => Math.min(Math.max(value, min), max);

export const clampInto = ({ x, y }: Point, box: Box): Point => ({ x: clamp(x, box.x, box.x + box.width), y: clamp(y, box.y, box.y + box.height) });

export const moveBy = <T extends Point>(item: T, by: Point): T => ({ ...item, x: item.x + by.x, y: item.y + by.y });

export const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.width - EPSILON && b.x < a.x + a.width - EPSILON && a.y < b.y + b.height - EPSILON && b.y < a.y + a.height - EPSILON;

export const holds = (outer: Box, inner: Box): boolean =>
  inner.x >= outer.x - EPSILON && inner.y >= outer.y - EPSILON && inner.x + inner.width <= outer.x + outer.width + EPSILON && inner.y + inner.height <= outer.y + outer.height + EPSILON;

/** The smallest box around all of `boxes`; nothing gives an empty box at 0. */
export const boundsOf = (boxes: readonly Box[]): Box => {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };

  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  return { x, y, width: Math.max(...boxes.map((box) => box.x + box.width)) - x, height: Math.max(...boxes.map((box) => box.y + box.height)) - y };
};

/** A line's points and its label, as boxes to measure. */
export const boxesOfLine = ({ points, label }: { readonly points: readonly Point[]; readonly label?: Box | undefined }): readonly Box[] => [
  ...points.map((point) => ({ ...point, width: 0, height: 0 })),
  ...(label === undefined ? [] : [label]),
];

/** `index` and every group around it. */
export const chainOf = (groups: readonly { readonly parent?: number | undefined }[], index: number | undefined): readonly number[] =>
  index === undefined ? [] : [index, ...chainOf(groups, groups[index]?.parent)];

/** The stretch of the segment inside `box`, a pixel in from its border; `undefined` when it stays out. */
export const clip = (from: Point, to: Point, box: Box): readonly [Point, Point] | undefined => {
  let first = 0;
  let last = 1;
  for (const axis of ['x', 'y'] as const) {
    const low = box[axis] + 1;
    const high = box[axis] + box[axis === 'x' ? 'width' : 'height'] - 1;
    const run = to[axis] - from[axis];
    if (run === 0 && (from[axis] <= low || from[axis] >= high)) return undefined;
    if (run === 0) continue;
    const a = (low - from[axis]) / run;
    const b = (high - from[axis]) / run;
    first = Math.max(first, Math.min(a, b));
    last = Math.min(last, Math.max(a, b));
  }
  const at = (share: number): Point => ({ x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share });
  return first < last ? [at(first), at(last)] : undefined;
};
