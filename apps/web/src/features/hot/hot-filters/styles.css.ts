import { button } from '@bot-2ch/ui/button';
import { iconButtonRow } from '@bot-2ch/ui/icon-button';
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

export const row = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '2',
  '@container (min-width: 32rem)': { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
});

export const switches = css({
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '3',
});

export const windows = css({
  display: 'flex',
  gap: '1',
});

export const window = css(button.raw({ variant: 'link' }), {
  touchReach: '1',
  '&[aria-current="page"]': { bg: 'accent.base', color: 'text.onAccent', borderColor: 'accent.base', fontWeight: 'semibold' },
});

/** As high as the select it stands in for. */
export const status = css({
  minHeight: 'targetMin',
  color: 'text.muted',
  fontSize: 'sm',
});

export const select = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  // RAC marks the Select root focus-visible with its trigger: only the trigger shows the ring.
  '&[data-focus-visible]::after': { content: 'none' },
});

export const selectLabel = css({ fontSize: 'xs', color: 'text.secondary' });

/** One width for every board. */
export const trigger = css(triggerStyle, { width: '[10rem]' });
