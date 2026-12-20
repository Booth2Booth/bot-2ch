import { barKind } from './kinds/bar';
import { groupKind } from './kinds/group';
import { lineKind } from './kinds/line';
import { statKind } from './kinds/stat';
import { timelineKind } from './kinds/timeline';

export const UI_KIND_BY_TYPE = {
  Line: lineKind,
  Bar: barKind,
  Timeline: timelineKind,
  Stat: statKind,
  Group: groupKind,
} as const;

export type UIType = keyof typeof UI_KIND_BY_TYPE;
