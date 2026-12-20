import { z } from 'zod';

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
} as const;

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

export const instantSchema = z.iso.datetime({ offset: true });
export const finiteNumberSchema = z.number().finite();
