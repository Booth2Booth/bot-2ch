import { truncateLabel } from '../_chart-svg/truncate';
import { angledTimeAxis, FLAT_LABEL_BASELINE, ROTATED_LABEL_OFFSET, rotatedMargin, type TimeAxis, type XLabelAngle } from '../_chart-svg/time-axis';
import { formatZoned } from '../_chart-svg/zone';

export type Span = { readonly start: number; readonly end: number; readonly label?: string | undefined };
export type Lane = { readonly name: string; readonly spans: readonly Span[] };

const WIDTH = 340;
const LEFT = 80;
const LABEL_CELLS = 12;
const RIGHT = 16;
const ROW = 32;
const TOP = 8;
const AXIS = 24;
const MIN_WIDTH = 3;

type TimelineModel = {
  readonly layout: { readonly width: number; readonly height: number; readonly labelX: number; readonly axisY: number };
  readonly barHeight: number;
  readonly xTicks: TimeAxis['ticks'];
  readonly xLabelAngle: number;
  readonly xLabelY: number;
  readonly lanes: readonly {
    readonly name: string;
    readonly fullName: string;
    readonly y: number;
    readonly spans: readonly { readonly x: number; readonly width: number; readonly label: string }[];
  }[];
};

type TimelineInput = { readonly lanes: readonly Lane[]; readonly timeZone: string; readonly xLabelAngle?: XLabelAngle | undefined };

export const timelineModel = ({ lanes, timeZone, xLabelAngle = 'auto' }: TimelineInput): TimelineModel => {
  const instants = lanes.flatMap((lane) => lane.spans.flatMap((span) => [span.start, span.end]));
  const domain = instants.length === 0 ? undefined : ([Math.min(...instants), Math.max(...instants)] as const);
  const angled = angledTimeAxis({ timeZone, domain, range: [LEFT, WIDTH - RIGHT], bounds: [0, WIDTH], requested: xLabelAngle });
  const { axis } = angled;
  const axisY = TOP + ROW * lanes.length;
  const flat = angled.angle === 0;
  return {
    layout: { width: WIDTH, height: axisY + (flat ? AXIS : rotatedMargin(angled.depth)), labelX: LEFT - 8, axisY },
    barHeight: ROW - 12,
    xTicks: axis.ticks,
    xLabelAngle: angled.angle,
    xLabelY: axisY + (flat ? FLAT_LABEL_BASELINE : ROTATED_LABEL_OFFSET),
    lanes: lanes.map((lane, position) => ({
      name: truncateLabel(lane.name, LABEL_CELLS),
      fullName: lane.name,
      y: TOP + ROW * position,
      spans: lane.spans.map((span) => ({
        x: axis.x(span.start),
        width: Math.max(MIN_WIDTH, axis.x(span.end) - axis.x(span.start)),
        label: span.label ?? '',
      })),
    })),
  };
};

export const timelineTable = ({ lanes, timeZone }: { readonly lanes: readonly Lane[]; readonly timeZone: string }) => ({
  columns: ['レーン', '開始', '終了', '内容'],
  rows: lanes.flatMap((lane) => lane.spans.map((span) => [lane.name, formatZoned(timeZone, span.start), formatZoned(timeZone, span.end), span.label ?? ''])),
});

export const timelineLegend = (lanes: readonly Lane[]) => lanes.map((lane, colorIndex) => ({ name: lane.name, colorIndex }));
