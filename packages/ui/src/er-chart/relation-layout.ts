import { boundsOf, boxesOfLine, centreOf, moveBy } from '../_diagram-svg/geometry';
import { placeGraph, type Box, type Point } from '../_diagram-svg/graph-layout';
import { estimateWidth, LINE_HEIGHT } from '../_diagram-svg/wrap-label';
import { COUNTS } from './count-text';
import { footprintOf, lineEndAt, lineHeight, loopAt, loopHeight, middlesOf, tableIn, type DrawnRelation, type Footprint, type LineEnd, type Size, type TableSide } from './table-side';

type Relation = { readonly from: number; readonly to: number; readonly label?: Size | undefined };
export type RelationLayoutInput = {
  readonly direction: 'down' | 'right';
  readonly tables: readonly Size[];
  /** `from` and `to` are indices into `tables`. */
  readonly relations: readonly Relation[];
};
export type RelationLayout = Size & { readonly tables: readonly Box[]; readonly relations: readonly DrawnRelation[] };

type Sideways = Omit<RelationLayoutInput, 'direction'> & { readonly count: Size };
type Drawing = Pick<RelationLayout, 'tables' | 'relations'>;

const COUNT_SIZE: Size = { width: Math.max(...COUNTS.map(estimateWidth)), height: LINE_HEIGHT };

const isLoop = ({ from, to }: Relation): boolean => from === to;

const footprintsOf = ({ tables, relations, count }: Sideways): readonly Footprint[] =>
  tables.map((table, index) => {
    const own = relations.filter(({ from, to }) => from === index || to === index);
    const loops = own.filter(isLoop);
    return footprintOf(
      table,
      count,
      own.length - loops.length,
      loops.map(({ label }) => label),
    );
  });

/** Takes a line straight through a column of boxes, so that it bends between columns and not over a table. */
const throughColumn = (boxes: readonly Box[], point: Point, isForward: boolean): readonly Point[] => {
  const column = boxes.filter((box) => Math.abs(centreOf(box).x - point.x) < 0.01);
  if (column.length === 0) return [point];

  const { x, width } = boundsOf(column);
  const [left, right] = [
    { x, y: point.y },
    { x: x + width, y: point.y },
  ];
  return isForward ? [left, right] : [right, left];
};

/** A relation between two tables: the way between them, without its ends. */
type Route = Relation & { readonly index: number; readonly isForward: boolean; readonly via: readonly Point[]; readonly room: Box | undefined };
type Place = { readonly rooms: readonly Box[]; readonly routes: readonly Route[] };

/** `layoutGraph` would take some lines out of the top of a table; here every line leaves by the sides, and `throughColumn` keeps it off the others. */
const placeTables = ({ relations }: Sideways, footprints: readonly Footprint[]): Place => {
  const between = relations.flatMap((relation, index) => (isLoop(relation) ? [] : [{ ...relation, index }]));
  const { nodes, edges } = placeGraph({ direction: 'right', nodes: footprints, groups: [], edges: between });
  const middleOf = (table: number): number => nodes[table]?.x ?? 0;
  const routes = between.map((relation, at) => {
    const { points = [], label: room } = edges[at] ?? {};
    return { ...relation, room, isForward: middleOf(relation.from) < middleOf(relation.to), via: points.slice(1, -1) };
  });
  return { rooms: nodes, routes };
};

type Attached = { readonly index: number; readonly end: 'from' | 'to'; readonly towards: number };

/** The ends on one side of a table, in the order their lines leave in, so that they do not cross there. */
const attachedTo = (routes: readonly Route[], table: number, side: TableSide['side']): readonly Attached[] =>
  routes
    .flatMap(({ index, from, to, isForward, via }): readonly Attached[] => {
      if (from === table && isForward === (side === 'after')) return [{ index, end: 'from', towards: via[0]?.y ?? 0 }];
      if (to === table && isForward === (side === 'before')) return [{ index, end: 'to', towards: via.at(-1)?.y ?? 0 }];
      return [];
    })
    .toSorted((a, b) => a.towards - b.towards);

type DrawnEnd = LineEnd & { readonly index: number; readonly end: 'from' | 'to' };
type DrawnTable = { readonly box: Box; readonly ends: readonly DrawnEnd[]; readonly loops: readonly (DrawnRelation & { readonly index: number })[] };

const drawTable = ({ relations, count }: Sideways, routes: readonly Route[], table: number, room: Box, footprint: Footprint): DrawnTable => {
  const box = tableIn(room, footprint);
  const loops = relations.flatMap((relation, index) => (isLoop(relation) && relation.from === table ? [{ index, label: relation.label }] : []));
  const [before, after] = [attachedTo(routes, table, 'before'), attachedTo(routes, table, 'after')];
  const sideOf = (side: TableSide['side'], heights: readonly number[]): TableSide => ({ table: box, gutter: footprint.gutter, count, side, heights });
  const linesOf = (attached: readonly Attached[]): readonly number[] => attached.map(() => lineHeight(count));
  const endsOn = (side: TableSide, attached: readonly Attached[]): readonly DrawnEnd[] => {
    const middles = middlesOf(side);
    return attached.map(({ index, end }, at) => ({ index, end, ...lineEndAt(side, middles[at] ?? 0) }));
  };

  const left = sideOf('before', linesOf(before));
  const right = sideOf('after', [...linesOf(after), ...loops.map(({ label }) => loopHeight(count, label))]);
  const loopMiddles = middlesOf(right).slice(after.length);
  return {
    box,
    ends: [...endsOn(left, before), ...endsOn(right, after)],
    loops: loops.map(({ index, label }, at) => ({ index, ...loopAt(right, loopMiddles[at] ?? 0, label) })),
  };
};

const drawRoute = ({ rooms }: Place, { from, to, isForward, via, room }: Route, columns: readonly Box[], start: LineEnd, end: LineEnd): DrawnRelation => {
  const pastColumn = (table: number, { points }: LineEnd): readonly Point[] => {
    const own = rooms[table];
    return own === undefined ? [] : throughColumn(columns, { x: centreOf(own).x, y: points[2].y }, isForward);
  };
  return {
    points: [...start.points, ...pastColumn(from, start).slice(1), ...via.flatMap((point) => throughColumn(columns, point, isForward)), ...pastColumn(to, end).slice(0, 1), ...end.points.toReversed()],
    counts: [start.count, end.count],
    label: room,
  };
};

const drawSideways = (input: Sideways): Drawing => {
  const footprints = footprintsOf(input);
  const place = placeTables(input, footprints);
  const { rooms, routes } = place;
  const drawn = footprints.flatMap((footprint, table) => {
    const room = rooms[table];
    return room === undefined ? [] : [drawTable(input, routes, table, room, footprint)];
  });

  const columns = [...rooms, ...routes.flatMap(({ room }) => (room === undefined ? [] : [room]))];
  const ends = drawn.flatMap((table) => table.ends);
  const loops = drawn.flatMap((table) => table.loops);
  const relations = input.relations.flatMap((_, index): readonly DrawnRelation[] => {
    const loop = loops.find((one) => one.index === index);
    if (loop !== undefined) return [{ points: loop.points, counts: loop.counts, label: loop.label }];

    const route = routes.find((one) => one.index === index);
    const [start, end] = (['from', 'to'] as const).map((which) => ends.find((one) => one.index === index && one.end === which));
    return route === undefined || start === undefined || end === undefined ? [] : [drawRoute(place, route, columns, start, end)];
  });
  return { tables: drawn.map(({ box }) => box), relations };
};

const mapDrawing = ({ tables, relations }: Drawing, box: (box: Box) => Box, point: (point: Point) => Point): Drawing => ({
  tables: tables.map(box),
  relations: relations.map(({ points, counts: [from, to], label }) => ({ points: points.map(point), counts: [box(from), box(to)], label: label === undefined ? undefined : box(label) })),
});

const swapSize = ({ width, height }: Size): Size => ({ width: height, height: width });
const swapPoint = ({ x, y }: Point): Point => ({ x: y, y: x });
const swapBox = (box: Box): Box => ({ ...swapPoint(box), ...swapSize(box) });

const drawDown = ({ tables, relations, count }: Sideways): Drawing => {
  const swapped = {
    tables: tables.map(swapSize),
    relations: relations.map(({ label, ...ends }) => ({ ...ends, label: label === undefined ? undefined : swapSize(label) })),
    count: swapSize(count),
  };
  return mapDrawing(drawSideways(swapped), swapBox, swapPoint);
};

/** Places tables and the lines between them. Each end of a line has a place of its own on its table, and room for its count. */
export const layoutRelations = ({ direction, tables, relations }: RelationLayoutInput): RelationLayout => {
  const input = { tables, relations, count: COUNT_SIZE };
  const drawing = direction === 'down' ? drawDown(input) : drawSideways(input);
  const { x, y, width, height } = boundsOf([...drawing.tables, ...drawing.relations.flatMap((relation) => [...boxesOfLine(relation), ...relation.counts])]);
  const move = <T extends Point>(item: T): T => moveBy(item, { x: -x, y: -y });
  return { width, height, ...mapDrawing(drawing, move, move) };
};
