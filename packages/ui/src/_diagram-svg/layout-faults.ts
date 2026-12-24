import { boundsOf, boxesOfLine, chainOf, EPSILON, holds, overlaps } from './geometry';
import type { Box, GraphInput, GraphLayout } from './graph-layout';

const anyPair = (boxes: readonly Box[], clash: (a: Box, b: Box, i: number, j: number) => boolean): boolean => boxes.some((a, i) => boxes.some((b, j) => j > i && clash(a, b, i, j)));

const hasFiniteCoordinates = ({ nodes, groups, edges }: GraphLayout): boolean => Object.values(boundsOf([...nodes, ...groups, ...edges.flatMap(boxesOfLine)])).every(Number.isFinite);

const nodesAreSound = ({ nodes, groups }: GraphInput, layout: GraphLayout): boolean =>
  !anyPair(layout.nodes, overlaps) &&
  layout.nodes.every((box, index) => {
    const own = chainOf(groups, nodes[index]?.group);
    return layout.groups.every((group, at) => (own.includes(at) ? holds(group, box) : !overlaps(box, group)));
  });

/** A member sits inside its group, below the title. */
const isUnderTitle = (group: Box, titleHeight: number, member: Box): boolean => holds({ ...group, y: group.y + titleHeight, height: group.height - titleHeight }, member);

const groupsAreSound = ({ nodes, groups }: GraphInput, layout: GraphLayout): boolean => {
  const related = (a: number, b: number): boolean => chainOf(groups, a).includes(b) || chainOf(groups, b).includes(a);
  const unrelatedApart = !anyPair(layout.groups, (a, b, i, j) => !related(i, j) && overlaps(a, b));

  return (
    unrelatedApart &&
    layout.groups.every((box, index) => {
      const { titleWidth = 0, titleHeight = 0 } = groups[index] ?? {};
      const members = [...layout.nodes.filter((_, at) => nodes[at]?.group === index), ...layout.groups.filter((_, at) => groups[at]?.parent === index)];
      return box.width >= titleWidth - EPSILON && members.every((member) => isUnderTitle(box, titleHeight, member));
    })
  );
};

const labelsAreSound = ({ groups }: GraphInput, layout: GraphLayout): boolean => {
  const labels = layout.edges.flatMap(({ label }) => (label === undefined ? [] : [label]));
  const titles = layout.groups.map((box, index) => ({ ...box, width: groups[index]?.titleWidth ?? 0, height: groups[index]?.titleHeight ?? 0 }));
  const taken = [...layout.nodes, ...titles];
  return labels.every((label) => !taken.some((box) => overlaps(label, box))) && !anyPair(labels, overlaps);
};

/** Whether boxes and labels are where they belong; lines may cross anything. */
export const isSound = (input: GraphInput, layout: GraphLayout): boolean =>
  hasFiniteCoordinates(layout) && nodesAreSound(input, layout) && groupsAreSound(input, layout) && labelsAreSound(input, layout);
