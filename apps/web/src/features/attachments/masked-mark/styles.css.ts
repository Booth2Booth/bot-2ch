import { css } from '#styled/css';

/** Opaque, so it reads on any picture; it takes no press, so the picture under it stays one target.
 * No zIndex: the picture is not positioned, and the thread bar (1) has to pass over the mark. */
export const root = css({
  display: 'inline-flex',
  alignItems: 'center',
  flexShrink: '0',
  gap: '1',
  paddingBlock: '[2px]',
  paddingInline: '1',
  borderWidth: '1px',
  borderStyle: 'solid',
  borderColor: 'border.default',
  bg: 'bg.canvas',
  color: 'text.primary',
  fontSize: 'xs',
  lineHeight: '[1.2]',
  whiteSpace: 'nowrap',
  '&[data-placement="corner"]': { position: 'absolute', top: '1', left: '1', pointerEvents: 'none' },
});
