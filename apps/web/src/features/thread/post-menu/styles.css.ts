import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { css, cx } from '#styled/css';

/**
 * In the post's inline padding, centred under the ⋯ of the thread's heading, whose box is wider and ends with the
 * column. An offset, not a margin: the header beside it keeps its width, so its text wraps as before.
 */
export const root = cx(iconButtonRow({ edge: 'end' }), css({ position: 'relative', insetInlineEnd: '[calc((token(sizes.gridButton) - token(sizes.targetMin)) / 2 - token(spacing.3))]' }));
