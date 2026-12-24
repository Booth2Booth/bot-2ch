import { Tab as AriaTab, TabList as AriaTabList, TabPanel as AriaTabPanel, Tabs as AriaTabs } from 'react-aria-components';
import type { TabListProps, TabPanelProps, TabProps, TabsProps } from 'react-aria-components';
import * as styles from './styles.css';

export { tabStyle } from './styles.css';

export const Tabs = (props: Omit<TabsProps, 'className' | 'style'>): React.JSX.Element => <AriaTabs {...props} className={styles.root} />;

export const TabList = <T extends object>(props: Omit<TabListProps<T>, 'className' | 'style'>): React.JSX.Element => <AriaTabList {...props} className={styles.tabList} />;

export const Tab = (props: Omit<TabProps, 'className' | 'style'>): React.JSX.Element => <AriaTab {...props} className={styles.tab} />;

export const TabPanel = (props: Omit<TabPanelProps, 'className' | 'style'>): React.JSX.Element => <AriaTabPanel {...props} className={styles.tabPanel} />;
