import { barKind } from './kinds/bar';
import { disclosureKind } from './kinds/disclosure';
import { groupKind } from './kinds/group';
import { lineKind } from './kinds/line';
import { statKind } from './kinds/stat';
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
} as const;

export type UIType = keyof typeof UI_KIND_BY_TYPE;
