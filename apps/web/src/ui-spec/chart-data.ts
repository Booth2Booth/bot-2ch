import { parseInstant } from '@bot-2ch/domain/ui-spec/instant';
import type { lineKind } from '@bot-2ch/domain/ui-spec/kinds/line';
import type { timelineKind } from '@bot-2ch/domain/ui-spec/kinds/timeline';
import type { LineChartProps } from '@bot-2ch/ui/line-chart';
import type { TimelineChartProps } from '@bot-2ch/ui/timeline-chart';
import type { z } from 'zod';

// Specs carry RFC 3339 instants with an offset; the charts take epoch milliseconds.

type LineSpecSeries = z.output<(typeof lineKind)['props']>['series'];
type TimelineSpecLanes = z.output<(typeof timelineKind)['props']>['lanes'];

export const toLineSeries = (series: LineSpecSeries): LineChartProps['series'] => series.map(({ name, points }) => ({ name, points: points.map(({ t, v }) => ({ t: parseInstant(t), v })) }));

export const toTimelineLanes = (lanes: TimelineSpecLanes): TimelineChartProps['lanes'] =>
  lanes.map(({ name, spans }) => ({ name, spans: spans.map(({ start, end, label }) => ({ start: parseInstant(start), end: parseInstant(end), label })) }));
