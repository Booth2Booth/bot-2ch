import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  paddingBlock: '2',
  paddingInline: '3',
  bg: 'bg.surface',
  fontSize: 'sm',
});

export const row = css({
  display: 'flex',
  flexWrap: 'wrap',
  columnGap: '3',
});

export const label = css({
  flexShrink: 0,
  minWidth: '[5em]',
  color: 'text.secondary',
});

export const value = css({
  flex: '[1 1 12em]',
  minWidth: '[0]',
  color: 'text.primary',
  overflowWrap: 'anywhere',
});

/** Each choice of an `any` on a line of its own. */
export const choice = css({ display: 'block' });
