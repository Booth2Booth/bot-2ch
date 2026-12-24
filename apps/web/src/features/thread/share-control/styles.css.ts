import { css } from '#styled/css';

/** One line box of the title (fontSize xl, lineHeight tight): the chip is centred in it, on the title's first line. As wide as the chip, which may still be to come. */
export const badgeRoot = css({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: '0',
  width: { base: '[4.5rem]', _finePointer: '[4.25rem]' },
  height: '[calc(token(fontSizes.xl) * token(lineHeights.tight))]',
});

/** A globe and 公開中: the state colour with its own text colour (text.onState is AA on state.on). */
export const badge = css({
  display: 'inline-flex',
  alignItems: 'center',
  gap: '1',
  paddingBlock: '1',
  paddingInline: '2',
  borderRadius: 'sm',
  bg: 'state.on',
  color: 'text.onState',
  fontSize: 'xs',
  fontWeight: 'semibold',
  lineHeight: 'tight',
  whiteSpace: 'nowrap',
});

/** A line of its own under the title and the buttons. */
export const error = css({
  flexBasis: 'full',
  textAlign: 'end',
  fontSize: 'sm',
  color: 'text.primary',
});
