/** Yields the parts of an image to keep; returns whether the whole image was understood. */
export type Pieces = Generator<Uint8Array, boolean>;

/** The bytes in all the kept parts; undefined when the image was not understood. */
export const totalOf = (pieces: Pieces): number | undefined => {
  let total = 0;
  let step = pieces.next();
  while (step.done !== true) {
    total = total + step.value.length;
    step = pieces.next();
  }
  return step.value ? total : undefined;
};

/** Joins the kept parts, walking twice so that nothing is built for an image that was not understood. */
export const assemble = (piecesOf: (bytes: Uint8Array) => Pieces, bytes: Uint8Array): Uint8Array<ArrayBuffer> | undefined => {
  const total = totalOf(piecesOf(bytes));
  if (total === undefined) return undefined;
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const piece of piecesOf(bytes)) {
    joined.set(piece, offset);
    offset = offset + piece.length;
  }
  return joined;
};
