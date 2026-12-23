import { iconButton } from '@bot-2ch/ui/icon-button';
import { css, cx } from '#styled/css';

const box = iconButton({ size: 'lg' });

/** In the popover the bell that is on is no toggle, so its colour goes by the look. */
export const bell = cx(box, css({ '&[data-look="on"]': { color: 'accent.base' } }));

/** The bell's box without the bell's behaviour. */
export const slot = cx(box, css({ pointerEvents: 'none' }));

/** The bell's "something to see" mark: a dot on the corner of its box, ringed in the header's background. */
export const dot = css({
  display: 'none',
  position: 'absolute',
  insetBlockStart: '[calc(var(--icon-button-pad) + 3px)]',
  insetInlineEnd: '[calc(var(--icon-button-pad) + 3px)]',
  boxSize: '[0.5rem]',
  borderRadius: 'full',
  bg: 'danger.base',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'bg.canvas',
  '&[data-attention]': { display: 'block' },
});

export const popover = css({
  maxWidth: '[min(20rem, calc(100vw - 2rem))]',
  padding: '2',
  borderRadius: 'md',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.elevated',
  color: 'text.primary',
  boxShadow: 'lg',
});

export const dialog = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  outline: 'none',
});

export const heading = css({
  color: 'text.secondary',
  fontSize: 'xs',
  fontWeight: 'semibold',
});

export const root = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1',
});

export const toggle = cx(box, css({ '&[aria-disabled="true"]': { cursor: 'progress', opacity: '0.7' } }));

export const hint = cx(box, css({ '&&': { cursor: 'help' }, '&[data-warning]': { color: 'danger.base' } }));

export const tooltip = css({
  maxWidth: '[min(16rem, calc(100vw - 2rem))]',
  paddingInline: '2',
  paddingBlock: '1',
  borderRadius: 'sm',
  bg: 'text.primary',
  color: 'bg.canvas',
  fontSize: 'xs',
});

export const steps = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1',
});

export const step = css({
  display: 'flex',
  alignItems: 'center',
  gap: '1',
  color: 'text.secondary',
});

export const srOnly = css({ srOnly: true });
