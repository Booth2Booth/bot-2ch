import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  padding: '2',
  bg: 'bg.surface',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.subtle',
});

export const heading = css({
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'space-between',
  columnGap: '3',
  fontSize: 'sm',
});

export const label = css({
  color: 'text.secondary',
  overflowWrap: 'anywhere',
});

export const value = css({
  color: 'text.primary',
  fontWeight: 'semibold',
  fontVariantNumeric: 'tabular-nums',
});

export const track = css({
  height: '[0.5rem]',
  bg: 'bg.subtle',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
});

export const fill = css({
  height: 'full',
  width: 'var(--progress-fill)',
  bg: 'accent.base',
});
