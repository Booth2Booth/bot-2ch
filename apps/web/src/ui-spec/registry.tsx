import { DISPLAY_TIME_ZONE } from '@bot-2ch/domain/display-time-zone';
import { CALLOUT_TONE_WORD } from '@bot-2ch/domain/ui-spec/kinds/callout';
import { progressReading } from '@bot-2ch/domain/ui-spec/kinds/progress';
import type { UI_KIND_BY_TYPE, UIType } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { type BaseComponentProps, type Components, defineRegistry } from '@json-render/react';
import { Badge } from '@bot-2ch/ui/badge';
import { BarChart } from '@bot-2ch/ui/bar-chart';
import { BoxPlotChart } from '@bot-2ch/ui/box-plot-chart';
import { Callout } from '@bot-2ch/ui/callout';
import { CurveChart } from '@bot-2ch/ui/curve-chart';
import { DataTable } from '@bot-2ch/ui/data-table';
import { DiagramChart } from '@bot-2ch/ui/diagram-chart';
import { ERChart } from '@bot-2ch/ui/er-chart';
import { HeatmapChart } from '@bot-2ch/ui/heatmap-chart';
import { IntervalChart } from '@bot-2ch/ui/interval-chart';
import { LineChart } from '@bot-2ch/ui/line-chart';
import { Panel } from '@bot-2ch/ui/panel';
import { PieChart } from '@bot-2ch/ui/pie-chart';
import { Progress } from '@bot-2ch/ui/progress';
import { ScatterChart } from '@bot-2ch/ui/scatter-chart';
import { SequenceChart } from '@bot-2ch/ui/sequence-chart';
import { StackedBarChart } from '@bot-2ch/ui/stacked-bar-chart';
import { StatTile } from '@bot-2ch/ui/stat-tile';
import { TimelineChart } from '@bot-2ch/ui/timeline-chart';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { uiCatalog } from './catalog';
import { guardRegistry } from './element-guard';
import { toLineSeries, toTimelineLanes } from './chart-data';
import { DisclosureRenderer } from './renderers/disclosure';
import { GridRenderer } from './renderers/grid';
import { GroupRenderer } from './renderers/group';
import { TabsRenderer } from './renderers/tabs';
import { TextRenderer } from './renderers/text';

type UIPropsOf<T extends UIType> = z.output<(typeof UI_KIND_BY_TYPE)[T]['props']>;

export type UIRenderer<T extends UIType> = (context: BaseComponentProps<UIPropsOf<T>>) => ReactNode;

/** One renderer per ui kind: a kind without one fails the typecheck. */
export type UIRenderers = { readonly [T in UIType]: UIRenderer<T> };

// Each entry reaches its renderer inside the arrow: text.tsx imports post-markdown, which imports this module.
export const UI_RENDERERS: UIRenderers = {
  Line: ({ props }) => <LineChart title={props.title} unit={props.unit} series={toLineSeries(props.series)} timeZone={DISPLAY_TIME_ZONE} xLabelAngle={props.xLabelAngle} />,
  Bar: ({ props }) => <BarChart title={props.title} unit={props.unit} bars={props.bars} />,
  Timeline: ({ props }) => <TimelineChart title={props.title} lanes={toTimelineLanes(props.lanes)} timeZone={DISPLAY_TIME_ZONE} xLabelAngle={props.xLabelAngle} />,
  Stat: ({ props }) => <StatTile {...props} />,
  Group: ({ props, children }) => <GroupRenderer props={props}>{children}</GroupRenderer>,
  Disclosure: ({ props, children }) => <DisclosureRenderer props={props}>{children}</DisclosureRenderer>,
  Text: ({ props }) => <TextRenderer props={props} />,
  Badge: ({ props }) => <Badge tone={props.tone}>{props.label}</Badge>,
  Callout: ({ props }) => (
    <Callout tone={props.tone} toneLabel={CALLOUT_TONE_WORD[props.tone]} title={props.title}>
      {props.text}
    </Callout>
  ),
  Table: ({ props }) => <DataTable title={props.title} columns={props.columns} rows={props.rows} />,
  Progress: ({ props }) => {
    const { percent, text } = progressReading(props);
    return <Progress label={props.label} percent={percent} valueText={text} />;
  },
  Panel: ({ props, children }) => <Panel title={props.title}>{children}</Panel>,
  Tabs: ({ props, children }) => <TabsRenderer props={props}>{children}</TabsRenderer>,
  Grid: ({ props, children }) => <GridRenderer props={props}>{children}</GridRenderer>,
  Pie: ({ props }) => <PieChart title={props.title} unit={props.unit} slices={props.slices} />,
  StackedBar: ({ props }) => <StackedBarChart title={props.title} unit={props.unit} series={props.series} bars={props.bars} />,
  Scatter: ({ props }) => <ScatterChart title={props.title} x={props.x} y={props.y} series={props.series} />,
  Heatmap: ({ props }) => <HeatmapChart title={props.title} unit={props.unit} columns={props.columns} rows={props.rows} />,
  Curve: ({ props }) => <CurveChart title={props.title} x={props.x} y={props.y} series={props.series} />,
  BoxPlot: ({ props }) => <BoxPlotChart title={props.title} unit={props.unit} boxes={props.boxes} />,
  Interval: ({ props }) => <IntervalChart title={props.title} unit={props.unit} reference={props.reference} rows={props.rows} />,
  Sequence: ({ props }) => <SequenceChart title={props.title} participants={props.participants} steps={props.steps} />,
  Diagram: ({ props }) => <DiagramChart title={props.title} direction={props.direction} nodes={props.nodes} groups={props.groups} edges={props.edges} />,
  ER: ({ props }) => <ERChart title={props.title} direction={props.direction} entities={props.entities} relations={props.relations} />,
};

// The catalog is built from a record, so json-render types every component's props as unknown. The Renderer only
// draws specs parseUISpec checked against each kind's schema, so each renderer gets the props of its own kind.
const CATALOG_COMPONENTS = UI_RENDERERS as Components<typeof uiCatalog>;

export const uiRegistry = guardRegistry(defineRegistry(uiCatalog, { components: CATALOG_COMPONENTS }).registry);
