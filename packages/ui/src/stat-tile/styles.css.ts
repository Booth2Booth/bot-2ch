import { css, cva } from '#styled/css';

export const root = css({
  display: 'inline-flex',
  flexDirection: 'column',
  gap: '1',
  margin: '0',
  padding: '3',
  bg: 'bg.surface',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.subtle',
});

export const label = css({
  fontSize: 'xs',
  color: 'text.secondary',
});

export const valueRoot = css({
  display: 'flex',
  alignItems: 'baseline',
  gap: '1',
  margin: '0',
  fontVariantNumeric: 'tabular-nums',
});

export const value = css({
  fontSize: 'xl',
  fontWeight: 'semibold',
  lineHeight: 'tight',
  color: 'text.primary',
});

export const unit = css({
  fontSize: 'sm',
  color: 'text.secondary',
});

export const delta = cva({
  base: {
    fontSize: 'sm',
    fontVariantNumeric: 'tabular-nums',
    color: 'text.secondary',
  },
  variants: {
    direction: {
      up: { color: 'state.on' },
      down: { color: 'danger.base' },
      flat: { color: 'text.secondary' },
    },
  },
});
