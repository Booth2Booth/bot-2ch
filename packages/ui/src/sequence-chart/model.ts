import { wrapLabel, type TextBlock } from '../_diagram-svg/wrap-label';
import type { ChartFrameProps } from '../chart-frame';

type Line = 'solid' | 'dashed';

export type SequenceStep =
  | { readonly kind: 'message'; readonly from: string; readonly to: string; readonly label: string; readonly line?: Line | undefined }
  /** `over` names one participant or two. */
  | { readonly kind: 'note'; readonly over: readonly string[]; readonly text: string };

export type SequenceInput = {
  readonly participants: readonly { readonly id: string; readonly label: string }[];
  readonly steps: readonly SequenceStep[];
};

type Box = { readonly x: number; readonly y: number; readonly width: number; readonly height: number };
type Head = { readonly x: number; readonly block: TextBlock; readonly frame: Box; readonly text: Box };
type Loop = { readonly width: number; readonly height: number };

type MessageRow = { readonly kind: 'message'; readonly block: TextBlock; readonly text: Box; readonly from: number; readonly to: number; readonly y: number; readonly line: Line };
type SelfRow = { readonly kind: 'self'; readonly block: TextBlock; readonly text: Box; readonly x: number; readonly y: number; readonly loop: Loop; readonly line: Line };
type NoteRow = { readonly kind: 'note'; readonly block: TextBlock; readonly text: Box; readonly frame: Box };
type Row = MessageRow | SelfRow | NoteRow;

export type SequenceModel = {
  readonly width: number;
  readonly height: number;
  readonly heads: readonly Head[];
  readonly lifeline: { readonly top: number; readonly bottom: number };
  readonly rows: readonly Row[];
};

const PADDING = { x: 10, y: 6 } as const;
const HEAD_MIN_WIDTH = 64;
const GAP = 16;
/** From a lifeline to the text beside it. */
const TEXT_GAP = 12;
const LABEL_TO_LINE = 3;
/** How far a note over two participants reaches past their lifelines: less than half of a head. */
const NOTE_REACH = 16;
const LOOP: Loop = { width: 32, height: 14 };

/** A step with its text wrapped and its participants as columns, numbered from 1: column 0 is the left edge. */
type Measured =
  | { readonly kind: 'message'; readonly block: TextBlock; readonly from: number; readonly to: number; readonly line: Line }
  | { readonly kind: 'self'; readonly block: TextBlock; readonly at: number; readonly line: Line }
  | { readonly kind: 'note'; readonly block: TextBlock; readonly left: number; readonly right: number };

type Numbered = { readonly step: SequenceStep; readonly number: number };

const numbered = (steps: readonly SequenceStep[]): readonly Numbered[] => steps.map((step, index) => ({ step, number: steps.slice(0, index + 1).filter(({ kind }) => kind === 'message').length }));

const columnFinder = (participants: SequenceInput['participants']): ((id: string) => number) => {
  const columns = new Map(participants.map(({ id }, index) => [id, index + 1]));
  return (id) => {
    const column = columns.get(id);
    if (column === undefined) throw new Error(`unknown participant "${id}"`);
    return column;
  };
};

const measure = ({ step, number }: Numbered, columnOf: (id: string) => number): Measured => {
  switch (step.kind) {
    case 'message': {
      const [from, to] = [columnOf(step.from), columnOf(step.to)];
      const drawn = { block: wrapLabel(`${number}. ${step.label}`), line: step.line ?? 'solid' };
      return from === to ? { kind: 'self', at: from, ...drawn } : { kind: 'message', from, to, ...drawn };
    }
    case 'note': {
      const over = step.over.map(columnOf);
      return { kind: 'note', block: wrapLabel(step.text), left: Math.min(...over), right: Math.max(...over) };
    }
  }
};

/** Two columns are at least `distance` apart. */
type Spacing = { readonly left: number; readonly right: number; readonly distance: number };

const bothSides = (column: number, distance: number): readonly Spacing[] => [
  { left: column - 1, right: column, distance },
  { left: column, right: column + 1, distance },
];

const spacingOf = (step: Measured): readonly Spacing[] => {
  const { width } = step.block;
  switch (step.kind) {
    case 'message':
      return [{ left: Math.min(step.from, step.to), right: Math.max(step.from, step.to), distance: width + TEXT_GAP * 2 }];
    case 'self':
      return [{ left: step.at, right: step.at + 1, distance: Math.max(LOOP.width, TEXT_GAP + width) + TEXT_GAP }];
    case 'note':
      return step.left === step.right ? bothSides(step.left, width / 2 + PADDING.x + TEXT_GAP) : [{ left: step.left, right: step.right, distance: width + (PADDING.x - NOTE_REACH) * 2 }];
  }
};

const headWidth = (block: TextBlock): number => Math.max(HEAD_MIN_WIDTH, block.width + PADDING.x * 2);

const headSpacing = (blocks: readonly TextBlock[]): readonly Spacing[] => {
  const halves = [0, ...blocks.map((block) => headWidth(block) / 2), 0];
  return halves.slice(1).map((half, index) => {
    const isEdge = index === 0 || index === blocks.length;
    return { left: index, right: index + 1, distance: (halves[index] ?? 0) + half + (isEdge ? 0 : GAP) };
  });
};

/** The x of each column, the two edges included, as far left as every spacing allows. */
const placeColumns = (count: number, spacings: readonly Spacing[]): readonly number[] =>
  Array.from({ length: count }, (_, column) => column).reduce<readonly number[]>((xs, column) => {
    const fromLeft = spacings.filter(({ right }) => right === column).map(({ left, distance }) => (xs[left] ?? 0) + distance);
    return [...xs, Math.max(0, ...fromLeft)];
  }, []);

const centred = ({ width, height }: TextBlock, x: number, y: number): Box => ({ x: x - width / 2, y, width, height });

const placeHeads = (blocks: readonly TextBlock[], xs: readonly number[]): readonly Head[] => {
  const height = Math.max(...blocks.map((block) => block.height)) + PADDING.y * 2;
  return blocks.map((block, index) => {
    const x = xs[index + 1] ?? 0;
    const width = headWidth(block);
    return { x, block, frame: { x: x - width / 2, y: 0, width, height }, text: centred(block, x, (height - block.height) / 2) };
  });
};

const placeRow = (step: Measured, xs: readonly number[], top: number): Row => {
  const { block } = step;
  const xOf = (column: number): number => xs[column] ?? 0;
  switch (step.kind) {
    case 'message': {
      const [from, to] = [xOf(step.from), xOf(step.to)];
      return { kind: 'message', block, from, to, line: step.line, text: centred(block, (from + to) / 2, top), y: top + block.height + LABEL_TO_LINE };
    }
    case 'self': {
      const x = xOf(step.at);
      return { kind: 'self', block, x, line: step.line, loop: LOOP, text: { x: x + TEXT_GAP, y: top, width: block.width, height: block.height }, y: top + block.height + LABEL_TO_LINE };
    }
    case 'note': {
      const [left, right] = [xOf(step.left), xOf(step.right)];
      const middle = (left + right) / 2;
      const width = step.left === step.right ? block.width + PADDING.x * 2 : right - left + NOTE_REACH * 2;
      return { kind: 'note', block, frame: { x: middle - width / 2, y: top, width, height: block.height + PADDING.y * 2 }, text: centred(block, middle, top + PADDING.y) };
    }
  }
};

const bottomOf = (row: Row): number => {
  switch (row.kind) {
    case 'message':
      return row.y;
    case 'self':
      return row.y + row.loop.height;
    case 'note':
      return row.frame.y + row.frame.height;
  }
};

/** Where everything of the diagram goes. It measures no DOM, so the server and the browser draw the same. */
export const sequenceModel = ({ participants, steps }: SequenceInput): SequenceModel => {
  const columnOf = columnFinder(participants);
  const blocks = participants.map(({ label }) => wrapLabel(label));
  const measured = numbered(steps).map((step) => measure(step, columnOf));
  const xs = placeColumns(participants.length + 2, [...headSpacing(blocks), ...measured.flatMap(spacingOf)]);
  const heads = placeHeads(blocks, xs);
  const top = Math.max(...heads.map(({ frame }) => frame.height));
  const rows = measured.reduce<readonly Row[]>((placed, step) => {
    const last = placed.at(-1);
    return [...placed, placeRow(step, xs, (last === undefined ? top : bottomOf(last)) + GAP)];
  }, []);
  const bottom = Math.max(top, ...rows.map(bottomOf)) + GAP;
  return { width: xs.at(-1) ?? 0, height: bottom, heads, lifeline: { top, bottom }, rows };
};

export const sequenceTable = ({ participants, steps }: SequenceInput): ChartFrameProps['table'] => {
  const labels = new Map(participants.map(({ id, label }) => [id, label]));
  const nameOf = (id: string): string => labels.get(id) ?? id;
  return {
    columns: ['番号', '元', '先', '内容'],
    rows: numbered(steps).map(({ step, number }) =>
      step.kind === 'message' ? [String(number), nameOf(step.from), nameOf(step.to), step.label] : ['', step.over.map(nameOf).join(' と '), '', step.text],
    ),
  };
};
