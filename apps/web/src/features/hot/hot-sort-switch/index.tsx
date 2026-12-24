import type { HotSort } from '@bot-2ch/domain/hot';
import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { HistoryIcon, HotIcon } from '@bot-2ch/ui/icons';
import { useCallback, useMemo } from 'react';
import { type Key, ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { Tooltip } from '@bot-2ch/ui/tooltip';
import { sortFromSelection } from '../hot-search';
import * as styles from './styles.css';

type Props = {
  readonly sort: HotSort;
  readonly onSort: (sort: HotSort) => void;
  /** At the end of a heading, or first in the filters of /hot, which narrow it with them. */
  readonly place: 'heading' | 'filters';
};

/** Two icons, named in a tooltip: Hot (勢い) or Latest (the most recent post first): one is always selected; arrow keys move between them. */
export const HotSortSwitch = ({ sort, onSort, place }: Props) => {
  const option = place === 'filters' ? styles.filterOption : styles.option;
  const selectedKeys = useMemo(() => [sort], [sort]);
  const handleChange = useCallback(
    (keys: Set<Key>) => {
      const next = sortFromSelection(keys);
      if (next !== undefined && next !== sort) onSort(next);
    },
    [onSort, sort],
  );
  return (
    <ToggleButtonGroup
      className={place === 'filters' ? styles.filterOptions : iconButtonRow({ size: 'lg', edge: 'end' })}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={selectedKeys}
      onSelectionChange={handleChange}
      aria-label="Sort threads by"
      lang="en"
    >
      <Tooltip content="Hot">
        <ToggleButton className={option} id="momentum" aria-label="Hot">
          <HotIcon />
        </ToggleButton>
      </Tooltip>
      <Tooltip content="Latest">
        <ToggleButton className={option} id="latest" aria-label="Latest">
          <HistoryIcon />
        </ToggleButton>
      </Tooltip>
    </ToggleButtonGroup>
  );
};
