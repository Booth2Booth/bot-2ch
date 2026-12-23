import { z } from 'zod';

import { defineUIKind, exampleElement } from '../define-ui-kind';
import { UI_LIMITS } from '../ui-spec';

const props = z.object({ labels: z.array(z.string().min(1).max(40)).min(2).max(UI_LIMITS.tabsPerElement) });

export const tabsKind = defineUIKind({
  type: 'Tabs',
  props,
  description:
    'Shows one child at a time, switched by the reader; the first is open. Give one label per child, in the same order. Use for the same view of several periods or subjects, and keep what everyone must see outside. Panel, Tabs and Grid nest at most 3 deep.',
  markdownOf: () => '',
  acceptsChildren: true,
  countsAsLayout: true,
  childrenIssue: ({ labels }, count) => (labels.length === count ? undefined : `Tabs needs one child per label (${labels.length} labels, ${count} children)`),
  summarize: ({ labels }, children) => `Tabs ${children.map((child, index) => `${labels[index]}: ${child}`).join('; ')}`,
  example: {
    root: 'tabs',
    elements: {
      tabs: exampleElement(props, 'Tabs', { labels: ['今日', '今週'] }, ['today', 'week']),
      today: { type: 'Stat', props: { label: 'レス', value: 312, unit: '件' } },
      week: { type: 'Stat', props: { label: 'レス', value: 1840, unit: '件' } },
    },
  },
});
