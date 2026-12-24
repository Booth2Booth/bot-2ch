import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  minWidth: '[0]',
  maxWidth: 'full',
  bg: 'bg.surface',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.subtle',
});

export const title = css({
  paddingInline: '2',
  paddingBlock: '1',
  fontSize: 'sm',
  fontWeight: 'semibold',
  color: 'text.primary',
  overflowWrap: 'anywhere',
});

/** The table never wraps its cells: what does not fit scrolls in here, not on the page. */
export const scrollBox = css({
  overflowX: 'auto',
  overscrollBehaviorX: 'contain',
  ringInset: 'accent',
});

export const table = css({
  minWidth: 'full',
  borderCollapse: 'collapse',
  fontSize: 'sm',
  fontVariantNumeric: 'tabular-nums',
  whiteSpace: 'nowrap',
  color: 'text.primary',
});

export const headCell = css({
  paddingInline: '2',
  paddingBlock: '[2px]',
  textAlign: 'start',
  fontWeight: 'semibold',
  color: 'text.secondary',
  bg: 'bg.muted',
  '&[data-align="end"]': { textAlign: 'end' },
});

export const cell = css({
  paddingInline: '2',
  paddingBlock: '[2px]',
  textAlign: 'start',
  borderBlockStartWidth: '1px',
  borderBlockStartStyle: 'solid',
  borderBlockStartColor: 'border.subtle',
  '&[data-align="end"]': { textAlign: 'end' },
});
