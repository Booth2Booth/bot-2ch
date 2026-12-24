import type { ReactNode } from 'react';
import { Tooltip as AriaTooltip, TooltipTrigger, type TooltipProps as AriaTooltipProps } from 'react-aria-components';
import * as styles from './styles.css';

// For a tooltip that something else opens (the notification notes).
export { tooltip } from './styles.css';

export type TooltipProps = {
  readonly content: ReactNode;
  readonly placement?: AriaTooltipProps['placement'];
  readonly delay?: number;
  /** A single focusable trigger element. */
  readonly children: ReactNode;
};

// react-aria keeps the tooltip open while hovered or focused and closes it on Escape (WCAG 1.4.13).
export const Tooltip = ({ content, placement = 'top', delay = 300, children }: TooltipProps): React.JSX.Element => (
  <TooltipTrigger delay={delay} closeDelay={0}>
    {children}
    <AriaTooltip className={styles.tooltip} placement={placement} offset={8}>
      {content}
    </AriaTooltip>
  </TooltipTrigger>
);
