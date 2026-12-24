import { css } from '#styled/css';

export const root = css({
  minWidth: '[0]',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.canvas',
});

export const title = css({
  paddingInline: '2',
  paddingBlock: '1',
  fontSize: 'xs',
  fontWeight: 'semibold',
  color: 'text.primary',
  bg: 'bg.muted',
  overflowWrap: 'anywhere',
});

/** One column that may be narrower than its content, so a wide child scrolls in its own box. */
export const body = css({
  display: 'grid',
  gridTemplateColumns: '[minmax(0, 1fr)]',
  gap: '2',
  padding: '2',
});
