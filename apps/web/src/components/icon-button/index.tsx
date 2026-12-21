import type { ReactNode, Ref } from 'react';
import { Button, type ButtonProps, Tooltip, TooltipTrigger } from 'react-aria-components';
import * as styles from './styles.css';

export type IconButtonProps = Omit<ButtonProps, 'children' | 'className' | 'aria-label'> & {
  /** The accessible name, said again in the tooltip on hover and keyboard focus. */
  readonly label: string;
  readonly ref?: Ref<HTMLButtonElement>;
  /** An aria-hidden icon from components/icon. */
  readonly children: ReactNode;
};

/** A square, 44 px (WCAG 2.5.5) button that shows only its icon; the name is its aria-label and the tooltip. */
export const IconButton = ({ label, children, ...props }: IconButtonProps) => (
  <TooltipTrigger delay={300} closeDelay={0}>
    <Button {...props} className={styles.root} aria-label={label}>
      {children}
    </Button>
    <Tooltip className={styles.tooltip} placement="bottom" offset={6}>
      {label}
    </Tooltip>
  </TooltipTrigger>
);
