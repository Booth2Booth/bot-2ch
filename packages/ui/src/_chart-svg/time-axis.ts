import { scaleUtc } from 'd3-scale';
import { shiftToZone } from './zone';

const DAY = 86_400_000;
const MINUTE = 60_000;
const TICK_COUNT = 3;
const MIN_SPAN = 5 * MINUTE;

type Anchor = 'start' | 'middle' | 'end';
type Tick = { readonly at: number; readonly x: number; readonly label: string; readonly anchor: Anchor };

// Upper bound of a 12 unit tabular digit; keeps edge labels inside the viewBox.
const CHAR_WIDTH = 7;

export type TimeAxis = {
  readonly x: (instant: number) => number;
  readonly ticks: readonly Tick[];
};

type TimeAxisInput = {
  readonly timeZone: string;
  /** `undefined` when there is no data: nothing to tick. */
  readonly domain: readonly [number, number] | undefined;
  readonly range: readonly [number, number];
  /** The viewBox extent the labels must stay inside. */
  readonly bounds: readonly [number, number];
};

const pad = (value: number): string => String(value).padStart(2, '0');

const anchorOf = (x: number, label: string, [low, high]: readonly [number, number]): Anchor => {
  const half = (label.length * CHAR_WIDTH) / 2;
  if (x - half < low) return 'start';
  return x + half > high ? 'end' : 'middle';
};

const labelOf = (shifted: Date, withDate: boolean): string => {
  const clock = `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
  return withDate ? `${pad(shifted.getUTCMonth() + 1)}/${pad(shifted.getUTCDate())} ${clock}` : clock;
};

/** At least MIN_SPAN wide, so ticks are never closer than a minute and labels stay distinct. */
const padded = ([from, to]: readonly [number, number]): readonly [number, number] => {
  const missing = Math.max(0, MIN_SPAN - (to - from));
  return [from - missing / 2, to + missing / 2];
};

/** Ticks come from `scaleUtc` over instants shifted by the zone offset, so every process agrees. */
export const timeAxis = ({ timeZone, domain, range, bounds }: TimeAxisInput): TimeAxis => {
  const [start, end] = padded(domain ?? [0, MIN_SPAN]);
  const scale = scaleUtc()
    .domain([shiftToZone(timeZone, start), shiftToZone(timeZone, end)])
    .range([...range]);
  const withDate = end - start > DAY;
  return {
    x: (instant) => scale(shiftToZone(timeZone, instant)),
    ticks:
      domain === undefined
        ? []
        : scale.ticks(TICK_COUNT).map((tick) => {
            const label = labelOf(tick, withDate);
            return { at: tick.getTime(), x: scale(tick), label, anchor: anchorOf(scale(tick), label, bounds) };
          }),
  };
};
