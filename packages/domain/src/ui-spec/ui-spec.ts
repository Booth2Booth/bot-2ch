import { z } from 'zod';

import { isRFC3339 } from './instant';

export const UI_LIMITS = {
  fencesPerPost: 4,
  elementsPerSpec: 20,
  // A child is another element of the same spec, so a parent has at most the other 19.
  childrenPerElement: 19,
  seriesPerChart: 8,
  pointsPerSeries: 500,
  barsPerChart: 50,
  textCharsPerSpec: 8000,
  lanesPerChart: 8,
  spansPerLane: 500,
  columnsPerTable: 10,
  rowsPerTable: 100,
  tabsPerElement: 8,
  // Panel, Tabs and Grid inside one another.
  layoutDepth: 3,
  slicesPerChart: 8,
  // A month of days, or 24 hours.
  columnsPerHeatmap: 31,
  rowsPerHeatmap: 24,
  outliersPerBox: 50,
  participantsPerSequence: 8,
  stepsPerSequence: 50,
  nodesPerDiagram: 40,
  edgesPerDiagram: 60,
  groupsPerDiagram: 8,
  groupDepth: 3,
  entitiesPerER: 20,
  columnsPerEntity: 20,
  relationsPerER: 30,
  // Table cells, StackedBar values, Scatter and Curve points, Heatmap cells, BoxPlot and Interval numbers, over every fence of the post.
  // An item of a diagram takes VALUES_PER_DIAGRAM_ITEM.
  drawnValuesPerPost: 4000,
} as const;

/** Values of one Table, StackedBar or Heatmap row, counted before they are read. No limit to tell authors: it is above every
 * column and series limit, so that a row a little too long is still compared with the columns. */
export const MAX_ROW_VALUES = 50;

/** What one item of a diagram (a participant or step of a Sequence, a node, line or group of a Diagram, a table or relation of an ER) takes of drawnValuesPerPost: it costs more to lay out than a number. */
export const VALUES_PER_DIAGRAM_ITEM = 10;

export type UIElement = {
  readonly type: string;
  readonly props: unknown;
  readonly children?: readonly string[];
};

export type UISpec = {
  readonly root: string;
  readonly elements: Readonly<Record<string, UIElement>>;
};

const uiElementSchema = z.object({
  type: z.string(),
  props: z.unknown(),
  children: z.array(z.string()).optional(),
});

export const uiSpecShapeSchema: z.ZodType<UISpec> = z.object({
  root: z.string(),
  elements: z.record(z.string(), uiElementSchema),
});

export const instantSchema = z.string().refine(isRFC3339, { message: 'must be an RFC 3339 date-time with seconds and an offset, e.g. 2026-12-20T09:00:00+09:00' });
export const finiteNumberSchema = z.number().finite();
export const diagramIDSchema = z.string().min(1).max(40);
/** A part of a total: not negative, and small enough that a sum of them stays finite. */
export const amountSchema = finiteNumberSchema.min(0).max(1e15);
