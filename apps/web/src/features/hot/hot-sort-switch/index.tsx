import type { HotSort } from '@bot-2ch/domain/hot';
import { iconButton, iconButtonRow } from '@bot-2ch/ui/icon-button';
import { HistoryIcon, HotIcon } from '@bot-2ch/ui/icons';
import { useCallback, useMemo } from 'react';
import { type Key, ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import { Tooltip } from '@bot-2ch/ui/tooltip';
import { sortFromSelection } from '../hot-search';

const option = iconButton({ size: 'lg', selected: 'fill' });

type Props = {
  readonly sort: HotSort;
  readonly onSort: (sort: HotSort) => void;
  /** The side of the column the switch sits at. */
  readonly edge?: 'start' | 'end';
};

/** Two icons, named in a tooltip: Hot (勢い) or Latest (the most recent post first): one is always selected; arrow keys move between them. */
export const HotSortSwitch = ({ sort, onSort, edge = 'start' }: Props) => {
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
      className={iconButtonRow({ size: 'lg', edge })}
      selectionMode="single"
      disallowEmptySelection
      selectedKeys={selectedKeys}
      onSelectionChange={handleChange}
      aria-label="Sort threads by"
      lang="en"
    >
      <Tooltip content="Hot">
        <ToggleButton className={option} id="momentum" aria-label="Hot">
          <HotIcon size={14} />
        </ToggleButton>
      </Tooltip>
      <Tooltip content="Latest">
        <ToggleButton className={option} id="latest" aria-label="Latest">
          <HistoryIcon size={14} />
        </ToggleButton>
      </Tooltip>
    </ToggleButtonGroup>
  );
};
