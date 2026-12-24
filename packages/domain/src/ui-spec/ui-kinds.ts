import { badgeKind } from './kinds/badge';
import { barKind } from './kinds/bar';
import { boxPlotKind } from './kinds/box-plot';
import { calloutKind } from './kinds/callout';
import { curveKind } from './kinds/curve';
import { diagramKind } from './kinds/diagram';
import { disclosureKind } from './kinds/disclosure';
import { erKind } from './kinds/er';
import { gridKind } from './kinds/grid';
import { groupKind } from './kinds/group';
import { heatmapKind } from './kinds/heatmap';
import { intervalKind } from './kinds/interval';
import { lineKind } from './kinds/line';
import { panelKind } from './kinds/panel';
import { pieKind } from './kinds/pie';
import { progressKind } from './kinds/progress';
import { scatterKind } from './kinds/scatter';
import { sequenceKind } from './kinds/sequence';
import { stackedBarKind } from './kinds/stacked-bar';
import { statKind } from './kinds/stat';
import { tableKind } from './kinds/table';
import { tabsKind } from './kinds/tabs';
import { textKind } from './kinds/text';
import { timelineKind } from './kinds/timeline';

export const UI_KIND_BY_TYPE = {
  Line: lineKind,
  Bar: barKind,
  Timeline: timelineKind,
  Stat: statKind,
  Group: groupKind,
  Disclosure: disclosureKind,
  Text: textKind,
  Badge: badgeKind,
  Callout: calloutKind,
  Table: tableKind,
  Progress: progressKind,
  Panel: panelKind,
  Tabs: tabsKind,
  Grid: gridKind,
  Pie: pieKind,
  StackedBar: stackedBarKind,
  Scatter: scatterKind,
  Heatmap: heatmapKind,
  Curve: curveKind,
  BoxPlot: boxPlotKind,
  Interval: intervalKind,
  Sequence: sequenceKind,
  Diagram: diagramKind,
  ER: erKind,
} as const;

export type UIType = keyof typeof UI_KIND_BY_TYPE;
