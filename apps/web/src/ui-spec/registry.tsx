import { DISPLAY_TIME_ZONE } from '@bot-2ch/domain/display-time-zone';
import type { UI_KIND_BY_TYPE, UIType } from '@bot-2ch/domain/ui-spec/ui-kinds';
import { type BaseComponentProps, type Components, defineRegistry } from '@json-render/react';
import { BarChart } from '@bot-2ch/ui/bar-chart';
import { LineChart } from '@bot-2ch/ui/line-chart';
import { StatTile } from '@bot-2ch/ui/stat-tile';
import { TimelineChart } from '@bot-2ch/ui/timeline-chart';
import type { ReactNode } from 'react';
import type { z } from 'zod';
import { uiCatalog } from './catalog';
import { guardRegistry } from './element-guard';
import { toLineSeries, toTimelineLanes } from './chart-data';
import { DisclosureRenderer } from './renderers/disclosure';
import { GroupRenderer } from './renderers/group';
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
};

// The catalog is built from a record, so json-render types every component's props as unknown. The Renderer only
// draws specs parseUISpec checked against each kind's schema, so each renderer gets the props of its own kind.
const CATALOG_COMPONENTS = UI_RENDERERS as Components<typeof uiCatalog>;

export const uiRegistry = guardRegistry(defineRegistry(uiCatalog, { components: CATALOG_COMPONENTS }).registry);
