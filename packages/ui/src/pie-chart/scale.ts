import { arc, pie, type PieArcDatum } from 'd3-shape';

export type Slice = { readonly label: string; readonly value: number };

const WIDTH = 340;
const HEIGHT = 196;
const RADIUS = 90;
/** Below this share the arc is narrower than its number. */
const NUMBER_SHARE = 0.06;
const NUMBER_RADIUS = RADIUS * 0.7;

const totalOf = (slices: readonly Slice[]): number => slices.reduce((sum, { value }) => sum + value, 0);

/** The share as a percentage with one decimal. Only 0 reads 0% and only the whole reads 100%. */
export const shareText = (value: number, total: number): string => {
  const percent = Number(((value * 100) / total).toFixed(1));
  if (percent === 0 && value > 0) return '<0.1%';
  if (percent === 100 && value < total) return '>99.9%';
  return `${percent}%`;
};

type PieModel = {
  readonly layout: { readonly width: number; readonly height: number; readonly radius: number };
  /** Coordinates are from the centre of the pie. */
  readonly slices: readonly {
    readonly number: number;
    readonly name: string;
    readonly path: string;
    readonly x: number;
    readonly y: number;
    readonly hasRoom: boolean;
  }[];
};

const outline = arc<PieArcDatum<Slice>>().innerRadius(0).outerRadius(RADIUS);
const middle = arc<PieArcDatum<Slice>>().innerRadius(NUMBER_RADIUS).outerRadius(NUMBER_RADIUS);

export const pieModel = ({ slices }: { readonly slices: readonly Slice[] }): PieModel => {
  const total = totalOf(slices);
  const largest = Math.max(...slices.map(({ value }) => value));
  // d3 divides the circle by the sum, which overflows for a sum near the smallest double.
  const arcs = pie<Slice>()
    .value(({ value }) => value / largest)
    .sort(null)([...slices]);
  return {
    layout: { width: WIDTH, height: HEIGHT, radius: RADIUS },
    slices: arcs
      .filter(({ data }) => data.value > 0)
      .map((datum) => {
        const [x, y] = middle.centroid(datum);
        return {
          number: datum.index + 1,
          name: `${datum.data.label} ${shareText(datum.data.value, total)}`,
          path: outline(datum) ?? '',
          x,
          y,
          hasRoom: datum.data.value / total >= NUMBER_SHARE,
        };
      }),
  };
};

export const pieLegend = (slices: readonly Slice[]) => {
  const total = totalOf(slices);
  return slices.map(({ label, value }, colorIndex) => ({ name: `${colorIndex + 1} ${label} ${shareText(value, total)}`, colorIndex }));
};

export const pieTable = ({ slices, unit }: { readonly slices: readonly Slice[]; readonly unit?: string | undefined }) => {
  const total = totalOf(slices);
  return {
    columns: ['項目', unit === undefined ? '値' : `値 (${unit})`, '割合'],
    rows: slices.map(({ label, value }) => [label, String(value), shareText(value, total)]),
  };
};
