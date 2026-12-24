import { button } from '@bot-2ch/ui/button';
import { css } from '#styled/css';

export const root = css({
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'flex-start',
  gap: '2',
  // A flex item defaults to min-width: auto, so a long code line would widen the post past the screen.
  minWidth: '[0]',
  maxWidth: 'full',
});

export const more = css(button.raw({ variant: 'link' }), { '&[data-failed]': { color: 'danger.base' } });
