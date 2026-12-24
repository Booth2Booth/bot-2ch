import { iconButton, iconButtonRow } from '@bot-2ch/ui/icon-button';
import { css } from '#styled/css';

export const option = iconButton({ size: 'lg', selected: 'fill' });

/** In the filters of /hot, the container: on phones narrower than 360 px a target is 36 px wide, to leave the board room. */
export const filterOption = css(iconButton.raw({ size: 'lg', selected: 'fill' }), {
  '@container (max-width: 22rem)': {
    width: { base: '[36px]', _finePointer: 'gridButton' },
    paddingInline: { base: '[4px]', _finePointer: '0' },
    '&::after': { insetInline: { base: '[1px]', _finePointer: '[-3px]' } },
  },
});

/** The first box stays on the edge of the column, whatever the width of its target. */
export const filterOptions = css(iconButtonRow.raw({ size: 'lg', edge: 'start' }), {
  '@container (max-width: 22rem)': { marginInlineStart: { base: '[-4px]', _finePointer: '0' } },
});
