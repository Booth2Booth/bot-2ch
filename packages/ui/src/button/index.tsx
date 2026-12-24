import { Button as AriaButton, type ButtonProps as AriaButtonProps } from 'react-aria-components';
import { button } from './styles.css';

// The same look for a link or a toggle, or merged with a place of the app's own: css(button.raw({ variant }), { … }).
export { button } from './styles.css';

export type ButtonVariant = 'primary' | 'secondary' | 'link' | 'ghost' | 'danger';

export type ButtonProps = Omit<AriaButtonProps, 'className' | 'style'> & { readonly variant?: ButtonVariant };

/** A text button: 24px high, and a little more than that under a finger. */
export const Button = ({ variant, ...props }: ButtonProps): React.JSX.Element => <AriaButton {...props} className={button({ variant })} />;
