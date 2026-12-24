import { clearLines } from './clear-lines';
import { compoundLayout } from './compound-layout';
import { fitCanvas } from './fit-canvas';
import { isSound } from './layout-faults';
import { nestedLayout } from './nested-layout';
import { reserveLoops } from './self-loops';
import { widenFrames } from './widen-frames';

export type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
export type Point = { readonly x: number; readonly y: number };
export type GraphInput = {
  readonly direction: 'down' | 'right';
  readonly nodes: readonly { readonly width: number; readonly height: number; readonly group?: number | undefined }[];
  readonly groups: readonly { readonly titleWidth: number; readonly titleHeight: number; readonly parent?: number | undefined }[];
  readonly edges: readonly { readonly from: number; readonly to: number; readonly label?: { readonly width: number; readonly height: number } | undefined }[];
};
export type GraphLayout = {
  readonly width: number;
  readonly height: number;
  readonly nodes: readonly Box[];
  readonly groups: readonly Box[];
  readonly edges: readonly { readonly points: readonly Point[]; readonly label?: Box | undefined }[];
};

/**
 * Boxes and lines as dagre places them, before `layoutGraph` reroutes any line.
 * The compound layout routes lines around a group's members, but dagre gets some graphs wrong; those are laid out group by group.
 */
export const placeGraph = (input: GraphInput): GraphLayout => {
  const compound = compoundLayout(input);
  return compound !== undefined && isSound(input, compound) ? compound : nestedLayout(input);
};

/** Places boxes and lines; indices in the result match the input. Groups must not be empty, and edges join nodes only. */
export const layoutGraph = (input: GraphInput): GraphLayout => {
  const { reserved, carve } = reserveLoops(input);
  return fitCanvas(widenFrames(input, carve(clearLines(reserved, placeGraph(reserved)))));
};
