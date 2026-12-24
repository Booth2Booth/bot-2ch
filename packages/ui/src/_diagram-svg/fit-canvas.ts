import { boundsOf, boxesOfLine, moveBy } from './geometry';
import type { GraphLayout } from './graph-layout';

/** Moves everything so it starts at 0, and measures it: dagre can leave edges outside its own size. */
export const fitCanvas = ({ nodes, groups, edges }: GraphLayout): GraphLayout => {
  const { x, y, width, height } = boundsOf([...nodes, ...groups, ...edges.flatMap(boxesOfLine)]);
  const by = { x: -x, y: -y };

  return {
    width,
    height,
    nodes: nodes.map((box) => moveBy(box, by)),
    groups: groups.map((box) => moveBy(box, by)),
    edges: edges.map(({ points, label }) => {
      const moved = points.map((point) => moveBy(point, by));
      return label === undefined ? { points: moved } : { points: moved, label: moveBy(label, by) };
    }),
  };
};
