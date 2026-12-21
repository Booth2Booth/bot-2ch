import type { PostNo } from '@bot-2ch/domain/model';
import { useCallback } from 'react';
import { Button, Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { MoreIcon } from '../../../components/icon';
import { useReportLink } from '../link-notice';
import { copyLink, linkDepsOf, postURL } from '../share';
import * as styles from './styles.css';

/** A post's ⋯ menu: copies the post's link (the page URL with `#res-N`), always to the clipboard. */
export const PostMenu = ({ no }: { readonly no: PostNo }) => {
  const report = useReportLink();
  const copy = useCallback(async () => {
    report(await copyLink(linkDepsOf(navigator, window), postURL(window.location, no)));
  }, [no, report]);
  return (
    <MenuTrigger>
      <Button className={styles.root} aria-label={`レス ${no} の操作`}>
        <MoreIcon />
      </Button>
      <Popover className={styles.popover} placement="bottom end" offset={4}>
        <Menu className={styles.menu}>
          <MenuItem className={styles.item} onAction={copy}>
            このレスのリンクをコピー
          </MenuItem>
        </Menu>
      </Popover>
    </MenuTrigger>
  );
};
