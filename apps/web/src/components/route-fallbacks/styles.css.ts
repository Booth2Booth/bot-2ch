import { css } from '#styled/css';

export const retry = css({
  alignSelf: 'flex-start',
  minHeight: 'control',
  paddingInline: '4',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.surface',
  color: 'bbs.link',
  cursor: 'pointer',
  '&[data-hovered]': { bg: 'bg.hover' },
});
