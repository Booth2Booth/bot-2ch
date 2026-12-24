import { iconButton, iconButtonRow } from '@bot-2ch/ui/icon-button';
import { triggerStyle } from '@bot-2ch/ui/select-field';
import { css, cx } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '3',
  containerType: 'inline-size',
});

export const form = css({
  display: 'flex',
  alignItems: 'flex-end',
  // Under a finger the invisible part of the button's target is gap enough.
  gap: { base: '0', _finePointer: '2' },
});

/** As tall as the input, with the button in its middle: the rest of its target is over and under the row. */
export const submitRoot = cx(iconButtonRow({ size: 'lg', edge: 'end' }), css({ alignItems: 'center', height: 'targetMin' }));

export const field = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  flex: '1',
  minWidth: '[0]',
});

/** One line: the board gives way first. Only what is not a control (a failed read) goes to a line of its own. */
export const row = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: { base: '0', _finePointer: '2' },
});

export const divider = css({
  flexShrink: '0',
  width: '[1px]',
  height: '[20px]',
  bg: 'border.default',
});

export const windows = iconButtonRow({ size: 'lg' });

/** The period is the glyph of an icon button. On the narrowest phones its target is 36 px wide, to leave the board room. */
export const window = css(iconButton.raw({ size: 'lg', selected: 'fill' }), {
  fontSize: 'sm',
  fontWeight: 'semibold',
  lineHeight: '[1]',
  letterSpacing: '[-0.02em]',
  '&:hover:not([data-selected])': { backgroundColor: 'bg.muted', color: 'text.primary' },
  '@container (max-width: 22.5rem)': {
    width: { base: '[36px]', _finePointer: 'gridButton' },
    paddingInline: { base: '[4px]', _finePointer: '0' },
    '&::after': { insetInline: { base: '[1px]', _finePointer: '[-3px]' } },
  },
});

export const select = css({
  position: 'relative',
  display: 'flex',
  flex: '[1 1 0]',
  justifyContent: 'flex-end',
  // The icon and the arrow; a long slug is cut before the row breaks.
  minWidth: '[4rem]',
  // RAC marks the Select root focus-visible with its trigger: only the trigger shows the ring.
  '&[data-focus-visible]::after': { content: 'none' },
});

export const trigger = css(triggerStyle, {
  width: 'auto',
  minWidth: '[0]',
  maxWidth: '[min(100%, 16rem)]',
  height: 'gridButton',
  gap: '1',
  touchReach: '3',
  color: 'text.secondary',
  '&[data-loading]': { opacity: '0.5' },
});

export const boardIcon = css({ '--icon-size': { base: '18px', _finePointer: '16px' }, flexShrink: '0' });

/** What is chosen lies in the trigger's own line, beside the icon. */
export const value = css({ display: 'contents' });

export const slug = css({
  minWidth: '[0]',
  paddingBlock: '[2px]',
  lineHeight: '[1.4]',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  color: 'text.primary',
});

/** Read out and not drawn: the icon stands for it. At the start of its box, as its margin would widen the page at the end. */
export const spoken = css({ srOnly: true, insetInlineStart: '0' });
