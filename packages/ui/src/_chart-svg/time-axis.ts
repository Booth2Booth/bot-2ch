import { scaleUtc } from 'd3-scale';
import { shiftToZone } from './zone';

const DAY = 86_400_000;
const PAD = 1_800_000;

export type TimeAxis = {
  readonly x: (instant: number) => number;
  readonly ticks: readonly { readonly x: number; readonly label: string }[];
};

type TimeAxisInput = {
  readonly timeZone: string;
  readonly domain: readonly [number, number];
  readonly range: readonly [number, number];
  readonly count: number;
};

const pad = (value: number): string => String(value).padStart(2, '0');

const labelOf = (shifted: Date, withDate: boolean): string => {
  const clock = `${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}`;
  return withDate ? `${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())} ${clock}` : clock;
};

/** Ticks come from `scaleUtc` over instants shifted by the zone offset, so every process agrees. */
export const timeAxis = ({ timeZone, domain, range, count }: TimeAxisInput): TimeAxis => {
  const [from, to] = domain;
  const [start, end] = from === to ? [from - PAD, to + PAD] : [from, to];
  const scale = scaleUtc()
    .domain([shiftToZone(timeZone, start), shiftToZone(timeZone, end)])
    .range([...range]);
  const withDate = end - start > DAY;
  return {
    x: (instant) => scale(shiftToZone(timeZone, instant)),
    ticks: scale.ticks(count).map((tick) => ({ x: scale(tick), label: labelOf(tick, withDate) })),
  };
};
