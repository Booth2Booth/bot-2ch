import type { tabsKind } from '@bot-2ch/domain/ui-spec/kinds/tabs';
import { Tab, TabList, TabPanel, Tabs } from '@bot-2ch/ui/tabs';
import { Children, type ReactElement, type ReactNode } from 'react';
import type { z } from 'zod';

export type TabsRendererProps = z.output<(typeof tabsKind)['props']>;

/** Tabs are told apart by position: two of them may have the same label. */
const tabID = (index: number): string => String(index);

export const TabsRenderer = ({ props, children }: { readonly props: TabsRendererProps; readonly children?: ReactNode }): ReactElement => (
  <Tabs>
    <TabList aria-label="表示の切り替え">
      {props.labels.map((label, index) => (
        <Tab key={tabID(index)} id={tabID(index)}>
          {label}
        </Tab>
      ))}
    </TabList>
    {Children.map(children, (child, index) => (
      <TabPanel id={tabID(index)}>{child}</TabPanel>
    ))}
  </Tabs>
);
