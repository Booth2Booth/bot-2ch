import type { HotSort } from '@bot-2ch/domain/hot';
import { useCallback, useMemo } from 'react';
import { type Key, ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { Tooltip } from '@bot-2ch/ui/tooltip';
import { HotIcon, RecentIcon } from '../../../components/icon';
import { sortFromSelection } from '../hot-search';
import * as styles from './styles.css';

/** Two icons, named in a tooltip: Hot (勢い) or Latest (the most recent post first): one is always selected; arrow keys move between them. */
export const HotSortSwitch = ({ sort, onSort }: { readonly sort: HotSort; readonly onSort: (sort: HotSort) => void }) => {
  const selectedKeys = useMemo(() => [sort], [sort]);
  const handleChange = useCallback(
    (keys: Set<Key>) => {
      const next = sortFromSelection(keys);
      if (next !== undefined && next !== sort) onSort(next);
    },
    [onSort, sort],
  );
  return (
    <ToggleButtonGroup className={styles.root} selectionMode="single" disallowEmptySelection selectedKeys={selectedKeys} onSelectionChange={handleChange} aria-label="Sort threads by" lang="en">
      <Tooltip content="Hot">
        <ToggleButton className={styles.option} id="momentum" aria-label="Hot">
          <HotIcon />
        </ToggleButton>
      </Tooltip>
      <Tooltip content="Latest">
        <ToggleButton className={styles.option} id="latest" aria-label="Latest">
          <RecentIcon />
        </ToggleButton>
      </Tooltip>
    </ToggleButtonGroup>
  );
};
