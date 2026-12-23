import type { ReactNode, Ref } from 'react';
import { Menu, MenuItem, type MenuItemProps, MenuTrigger, Popover, Separator } from 'react-aria-components';
import { IconButton, type IconButtonProps } from '../icon-button';
import { MoreIcon } from '../icons';
import * as styles from './styles.css';

export type IconMenuProps = Pick<IconButtonProps, 'aria-label' | 'aria-describedby' | 'size' | 'isPending' | 'lang'> & {
  /** What the button shows; ⋯ unless given. */
  readonly icon?: ReactNode;
  /** The button, which stays when the menu closes: what an item opens is placed at it. */
  readonly buttonRef?: Ref<HTMLButtonElement>;
  readonly onOpenChange?: (isOpen: boolean) => void;
  /** IconMenuItem, IconMenuLink and IconMenuSeparator. */
  readonly children: ReactNode;
};

/** An icon button that opens a menu. A dialog that an item opens belongs beside the menu, not in it: the item is gone by then. */
export const IconMenu = ({ icon, buttonRef, size, onOpenChange, children, ...button }: IconMenuProps): React.JSX.Element => (
  <MenuTrigger onOpenChange={onOpenChange}>
    <IconButton {...button} ref={buttonRef} size={size}>
      {icon ?? <MoreIcon size={size === 'lg' ? 14 : 12} />}
    </IconButton>
    <Popover className={styles.popover} placement="bottom end" offset={4}>
      <Menu className={styles.menu}>{children}</Menu>
    </Popover>
  </MenuTrigger>
);

type EntryProps = { readonly label: string; readonly icon: ReactNode; readonly lang?: string };

const Entry = ({ label, icon }: Omit<EntryProps, 'lang'>) => (
  <>
    <span className={styles.icon}>{icon}</span>
    {label}
  </>
);

export type IconMenuItemProps = EntryProps & { readonly onAction?: () => void; readonly isDisabled?: boolean };

export const IconMenuItem = ({ label, icon, ...item }: IconMenuItemProps): React.JSX.Element => (
  <MenuItem {...item} className={styles.item} textValue={label}>
    <Entry label={label} icon={icon} />
  </MenuItem>
);

export type IconMenuLinkProps = EntryProps & { readonly href: string; readonly isCurrent?: boolean };

/** react-aria passes no aria-current on to a menu item. */
const currentPage: MenuItemProps['render'] = (props) =>
  'href' in props ? (
    <a {...props} aria-current="page">
      {props.children}
    </a>
  ) : (
    <div {...props} />
  );

/** A real link: the app's RouterProvider follows it, and the browser can open it in a tab. */
export const IconMenuLink = ({ label, icon, isCurrent = false, ...link }: IconMenuLinkProps): React.JSX.Element => (
  <MenuItem {...link} className={styles.item} textValue={label} render={isCurrent ? currentPage : undefined}>
    <Entry label={label} icon={icon} />
  </MenuItem>
);

export const IconMenuSeparator = (): React.JSX.Element => <Separator className={styles.separator} />;
