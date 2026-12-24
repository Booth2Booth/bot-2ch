/** The four corners of a text's box in page pixels, in order: a rotated label keeps its slant. */
export type Corners = readonly (readonly [x: number, y: number])[];
export type PlacedText = { readonly text: string; readonly corners: Corners };
export type OverlappingTexts = { readonly texts: readonly [string, string]; readonly depth: number };

/** Boxes that share no more than this only touch: a text's box is a little taller than its glyphs. */
const TOUCH_PX = 1;

const edgeNormals = (corners: Corners): Corners =>
  corners.flatMap(([x, y], index) => {
    const [nextX, nextY] = corners[(index + 1) % corners.length] ?? [x, y];
    const length = Math.hypot(nextX - x, nextY - y);
    return length === 0 ? [] : [[(y - nextY) / length, (nextX - x) / length] as const];
  });

const sharedLength = (a: Corners, b: Corners, [axisX, axisY]: Corners[number]): number => {
  const alongA = a.map(([x, y]) => x * axisX + y * axisY);
  const alongB = b.map(([x, y]) => x * axisX + y * axisY);
  return Math.min(Math.max(...alongA), Math.max(...alongB)) - Math.max(Math.min(...alongA), Math.min(...alongB));
};

/** How far two boxes reach into each other (separating axis theorem); zero or less when a line fits between them. */
const overlapDepth = (a: Corners, b: Corners): number => Math.min(...[...edgeNormals(a), ...edgeNormals(b)].map((axis) => sharedLength(a, b, axis)));

/** Every pair of texts whose boxes lie over each other. */
export const overlappingTexts = (texts: readonly PlacedText[]): readonly OverlappingTexts[] =>
  texts.flatMap((a, index) =>
    texts.slice(index + 1).flatMap((b) => {
      const depth = overlapDepth(a.corners, b.corners);
      return depth > TOUCH_PX ? [{ texts: [a.text, b.text] as const, depth }] : [];
    }),
  );
