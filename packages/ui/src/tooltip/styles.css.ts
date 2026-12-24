import { css } from '#styled/css';

export const tooltip = css({
  maxWidth: '[min(16rem, calc(100vw - 2rem))]',
  paddingBlock: '1',
  paddingInline: '2',
  bg: 'bg.elevated',
  color: 'text.primary',
  fontSize: '2xs',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  boxShadow: 'md',
});
