import { badgeKind } from './kinds/badge';
import { barKind } from './kinds/bar';
import { calloutKind } from './kinds/callout';
import { disclosureKind } from './kinds/disclosure';
import { groupKind } from './kinds/group';
import { lineKind } from './kinds/line';
import { progressKind } from './kinds/progress';
import { statKind } from './kinds/stat';
import { tableKind } from './kinds/table';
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
} as const;

export type UIType = keyof typeof UI_KIND_BY_TYPE;
