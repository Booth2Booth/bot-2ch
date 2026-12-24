import type { HotSort, HotWindow } from '@bot-2ch/domain/hot';
import type { BoardSlug } from '@bot-2ch/domain/model';
import { inputLabel, textInput } from '@bot-2ch/ui/field-row';
import { IconButton } from '@bot-2ch/ui/icon-button';
import { CalendarIcon, FilterIcon, GridIcon, HourglassIcon, type IconProps, SunIcon } from '@bot-2ch/ui/icons';
import { SelectArrow, listBox, option, popover } from '@bot-2ch/ui/select-field';
import { Tooltip } from '@bot-2ch/ui/tooltip';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { type FormEvent, type ReactElement, type ReactNode, useCallback, useMemo } from 'react';
import { Button, Focusable, Form, Input, type Key, Label, ListBox, ListBoxItem, Popover, SearchField, Select, SelectValue } from 'react-aria-components';
import { QueryBoundary } from '../../../components/query-boundary';
import { useApiClient } from '../../api/api-context';
import { boardActivityQueryOptions } from '../../api/social';
import { HOT_WINDOW_LABELS } from '../format-rate';
import { boardOptions, sortSearch } from '../hot-search';
import type { HotSearch } from '../hot-search';
import { HotSortSwitch } from '../hot-sort-switch';
import { filterOption } from '../hot-sort-switch/styles.css';
import * as styles from './styles.css';

/** Title keyword; submitting changes the URL, which runs the ranking again. */
export const HotQueryForm = ({ query, onQuery }: { readonly query: string; readonly onQuery: (query: string) => void }) => {
  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const value = new FormData(event.currentTarget).get('q');
      onQuery(typeof value === 'string' ? value.trim() : '');
    },
    [onQuery],
  );
  return (
    <search>
      <Form className={styles.form} onSubmit={handleSubmit}>
        <SearchField className={styles.field} name="q" defaultValue={query}>
          <Label className={inputLabel} lang="en">
            Thread title
          </Label>
          <Input className={textInput} />
        </SearchField>
        <div className={styles.submitRoot}>
          <IconButton size="lg" aria-label="Filter" tooltip="Filter" type="submit" lang="en">
            <FilterIcon />
          </IconButton>
        </div>
      </Form>
    </search>
  );
};

/** An hour runs out, a day has one sun, a week is on the calendar. */
const WINDOW_ICONS: Readonly<Record<HotWindow, (props: IconProps) => ReactElement>> = { '1h': HourglassIcon, '24h': SunIcon, '7d': CalendarIcon };

const WindowLink = ({ search, window, label }: { readonly search: HotSearch; readonly window: HotWindow; readonly label: string }) => {
  const next = useMemo(() => ({ ...search, window, sort: sortSearch(search.sort) }), [search, window]);
  const isCurrent = search.window === window;
  const Icon = WINDOW_ICONS[window];
  return (
    <Tooltip content={label}>
      <Focusable>
        <Link className={filterOption} to="/hot" search={next} aria-label={label} aria-current={isCurrent ? 'page' : undefined} data-selected={isCurrent ? '' : undefined}>
          <Icon />
        </Link>
      </Focusable>
    </Tooltip>
  );
};

/** The periods as icons, named in a tooltip: each is a shareable URL and keeps the other filters. */
export const HotWindowSwitch = ({ search }: { readonly search: HotSearch }) => (
  <nav className={styles.windows} lang="en" aria-label="Time window">
    {HOT_WINDOW_LABELS.map(({ window, label }) => (
      <WindowLink key={window} search={search} window={window} label={label} />
    ))}
  </nav>
);

/** The option for every board; `*` is never a board slug. */
const ALL_BOARDS = '*';
const ALL_BOARDS_LABEL = <span lang="en">All boards</span>;
const LOADING_LABEL = <span lang="en">Loading boards…</span>;

/** The slug is drawn; `said` is what a screen reader hears of the choice as well. */
const BoardMark = ({ board, said }: { readonly board: BoardSlug | undefined; readonly said: ReactNode }) => (
  <>
    {board === undefined ? null : <span className={styles.slug}>/{board}</span>}
    <span className={styles.spoken}> {said}</span>
  </>
);

type BoardFilterProps = { readonly board: BoardSlug | undefined; readonly onBoard: (board: BoardSlug | undefined) => void };

/** One board or every board; the options come from the board list. The trigger shows an icon, and the slug of a chosen board. */
export const HotBoardFilter = ({ board, onBoard }: BoardFilterProps) => {
  const client = useApiClient();
  const { data } = useSuspenseQuery(boardActivityQueryOptions(client));
  const options = useMemo(
    () =>
      boardOptions(
        data.map((activity) => activity.board),
        board,
      ),
    [data, board],
  );
  const handleChange = useCallback((key: Key | null) => onBoard(key === null || key === ALL_BOARDS ? undefined : (String(key) as BoardSlug)), [onBoard]);
  const chosen = options.find(({ slug }) => slug === board)?.title ?? ALL_BOARDS_LABEL;
  return (
    <Select className={styles.select} selectedKey={board ?? ALL_BOARDS} onSelectionChange={handleChange}>
      <Label className={styles.spoken} lang="en">
        Board
      </Label>
      <Tooltip content={chosen}>
        <Button className={styles.trigger}>
          <GridIcon className={styles.boardIcon} />
          <SelectValue className={styles.value}>
            <BoardMark board={board} said={chosen} />
          </SelectValue>
          <SelectArrow />
        </Button>
      </Tooltip>
      <Popover className={popover} placement="bottom end">
        <ListBox className={listBox}>
          <ListBoxItem className={option} id={ALL_BOARDS} lang="en">
            All boards
          </ListBoxItem>
          {options.map((one) => (
            <ListBoxItem key={one.slug} className={option} id={one.slug}>
              {one.title}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
};

/** Drawn as the trigger will be, so that its coming moves nothing. */
export const HotBoardFilterSkeleton = ({ board }: { readonly board: BoardSlug | undefined }) => (
  <div className={styles.select}>
    <p className={styles.trigger} data-loading="">
      <GridIcon className={styles.boardIcon} />
      <BoardMark board={board} said={LOADING_LABEL} />
      <SelectArrow />
    </p>
  </div>
);

const NO_KEYS: readonly unknown[] = [];

type RowProps = { readonly search: HotSearch; readonly onSort: (sort: HotSort) => void; readonly onBoard: BoardFilterProps['onBoard'] };

/** The order, the time window and the board on one line, whatever the width. */
export const HotFilterRow = ({ search, onSort, onBoard }: RowProps) => (
  <div className={styles.row}>
    <HotSortSwitch place="filters" sort={search.sort} onSort={onSort} />
    <span className={styles.divider} aria-hidden="true" />
    <HotWindowSwitch search={search} />
    <QueryBoundary fallback={<HotBoardFilterSkeleton board={search.board} />} resetKeys={NO_KEYS}>
      <HotBoardFilter board={search.board} onBoard={onBoard} />
    </QueryBoundary>
  </div>
);
