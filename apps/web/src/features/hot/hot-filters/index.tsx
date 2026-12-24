import type { HotWindow } from '@bot-2ch/domain/hot';
import type { BoardSlug } from '@bot-2ch/domain/model';
import { inputLabel, textInput } from '@bot-2ch/ui/field-row';
import { IconButton } from '@bot-2ch/ui/icon-button';
import { FilterIcon } from '@bot-2ch/ui/icons';
import { SelectArrow, listBox, option, popover, value } from '@bot-2ch/ui/select-field';
import { useSuspenseQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { type FormEvent, useCallback, useMemo } from 'react';
import { Button, Form, Input, type Key, Label, ListBox, ListBoxItem, Popover, SearchField, Select, SelectValue } from 'react-aria-components';
import { useApiClient } from '../../api/api-context';
import { boardActivityQueryOptions } from '../../api/social';
import { HOT_WINDOW_LABELS } from '../format-rate';
import { boardOptions, sortSearch } from '../hot-search';
import type { HotSearch } from '../hot-search';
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

const WindowLink = ({ search, window, label }: { readonly search: HotSearch; readonly window: HotWindow; readonly label: string }) => {
  const next = useMemo(() => ({ ...search, window, sort: sortSearch(search.sort) }), [search, window]);
  return (
    <Link className={styles.window} to="/hot" search={next} aria-current={search.window === window ? 'page' : undefined}>
      {label}
    </Link>
  );
};

/** 1h / 24h / 7d as links: each is a shareable URL and keeps the other filters. */
export const HotWindowSwitch = ({ search }: { readonly search: HotSearch }) => (
  <nav className={styles.windows} lang="en" aria-label="Time window">
    {HOT_WINDOW_LABELS.map(({ window, label }) => (
      <WindowLink key={window} search={search} window={window} label={label} />
    ))}
  </nav>
);

/** The option for every board; `*` is never a board slug. */
const ALL_BOARDS = '*';

/** One board or every board; the options come from the board list. */
export const HotBoardFilter = ({ board, onBoard }: { readonly board?: BoardSlug; readonly onBoard: (board: BoardSlug | undefined) => void }) => {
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
  return (
    <Select className={styles.select} selectedKey={board ?? ALL_BOARDS} onSelectionChange={handleChange}>
      <Label className={styles.selectLabel} lang="en">
        Board
      </Label>
      <Button className={styles.trigger}>
        <SelectValue className={value} />
        <SelectArrow />
      </Button>
      <Popover className={popover}>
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

export const HotBoardFilterSkeleton = () => (
  <p className={styles.status} lang="en">
    Loading boards…
  </p>
);
