import type { Ref } from 'react';
import { Button as AriaButton, type ButtonProps as AriaButtonProps, type TooltipProps } from 'react-aria-components';
import { Tooltip } from '../tooltip';
import { iconButton } from './styles.css';

// The same box for a link, a toggle or a menu trigger that shows only an icon.
export { iconButton, iconButtonRow } from './styles.css';

export type IconButtonProps = Omit<AriaButtonProps, 'className' | 'style' | 'aria-label'> & {
  readonly 'aria-label': string;
  readonly tooltip?: string;
  readonly tooltipPlacement?: TooltipProps['placement'];
  /** The drawn box: 24 px (sm, md: dense rows) or 28 px (lg, toolbars and headers). Under a finger each is the middle of a 44 px target. It also sizes an icon that has no size of its own. */
  readonly size?: 'sm' | 'md' | 'lg';
  readonly variant?: 'ghost' | 'outline';
  readonly ref?: Ref<HTMLButtonElement>;
};

/** A button that shows only its icon (icons), named by its aria-label. */
export const IconButton = ({ tooltip, tooltipPlacement = 'bottom', size, variant, 'aria-label': ariaLabel, ...props }: IconButtonProps): React.JSX.Element => {
  const button = <AriaButton {...props} aria-label={ariaLabel} className={iconButton({ size, variant })} />;
  if (tooltip === undefined) return button;
  return (
    <Tooltip content={tooltip} placement={tooltipPlacement}>
      {button}
    </Tooltip>
  );
};
