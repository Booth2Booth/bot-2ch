import { css } from '#styled/css';
import { popoverStyle, triggerStyle } from '../select-field/styles.css';

/** Read only and short, so its label stays beside it. */
export const currentRow = css({ display: 'flex', alignItems: 'baseline', gap: '2', margin: '0' });

export const current = css({
  minWidth: '[0]',
  margin: '0',
  fontSize: 'xs',
  color: 'text.primary',
  overflowWrap: 'anywhere',
});

/** RAC marks the Select's root focus-visible while its trigger is: only the trigger shows the ring. */
export const destination = css({ '&[data-focus-visible]::after': { content: 'none' } });

export const label = css({ flexShrink: '0', fontSize: 'xs', color: 'text.secondary' });

export const requiredText = css({ srOnly: true });

/** While the request is out the trigger keeps the focus, greyed out. */
export const trigger = css(triggerStyle, { '&[data-pending]': { color: 'text.muted', cursor: 'progress' } });

/** As wide as the trigger: a long name wraps. */
export const popover = css(popoverStyle, { width: 'var(--trigger-width)' });

export const option = css({
  display: 'flex',
  alignItems: 'center',
  gap: '2',
  minHeight: 'targetMin',
  paddingInline: '2',
  lineHeight: '[1.2]',
  fontSize: 'xs',
  color: 'text.secondary',
  borderRadius: 'sm',
  cursor: 'pointer',
  outline: 'none',
  overflowWrap: 'anywhere',
  '&[data-selected]': { color: 'accent.base', fontWeight: 'semibold' },
  // A check mark, so the choice does not rest on colour. `::before`: the global focus ring draws on `::after`.
  '&[data-selected]::before': {
    content: '""',
    order: '1',
    flexShrink: '0',
    width: '[0.35rem]',
    height: '[0.65rem]',
    marginInlineStart: 'auto',
    borderStyle: 'solid',
    borderColor: '[currentColor]',
    borderWidth: '[0 2px 2px 0]',
    transform: 'rotate(45deg)',
  },
  '&[data-focused]:not([data-selected])': { bg: 'bg.muted', color: 'text.primary' },
  '&[data-focused][data-selected]': { bg: 'bg.muted', color: 'text.primary' },
});
