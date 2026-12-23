import type { PostNo } from '@bot-2ch/domain/model';
import { IconButton, iconButtonRow } from '@bot-2ch/ui/icon-button';
import { MoreIcon } from '@bot-2ch/ui/icons';
import { useCallback } from 'react';
import { Menu, MenuItem, MenuTrigger, Popover } from 'react-aria-components';
import { useModeration } from '../../moderation/thread-moderation';
import { useReportLink } from '../link-notice';
import { browserLinkDeps, copyLink, postURL } from '../share';
import * as styles from './styles.css';

type Props = {
  readonly no: PostNo;
  /** A deleted post keeps its link and has nothing left to delete. */
  readonly isDeleted: boolean;
};

/** A post's ⋯ menu: copies the post's link (the page URL with `#res-N`) and, for an admin, deletes the post. */
export const PostMenu = ({ no, isDeleted }: Props) => {
  const moderation = useModeration();
  const report = useReportLink();
  const copy = useCallback(async () => {
    report(await copyLink(browserLinkDeps(), postURL(window.location, no)));
  }, [no, report]);
  const remove = useCallback(() => moderation?.deletePost(no), [moderation, no]);
  return (
    <MenuTrigger>
      <div className={iconButtonRow({ edge: 'end' })}>
        <IconButton aria-label={`レス ${no} の操作`}>
          <MoreIcon />
        </IconButton>
      </div>
      <Popover className={styles.popover} placement="bottom end" offset={4}>
        <Menu className={styles.menu}>
          <MenuItem className={styles.item} onAction={copy}>
            このレスのリンクをコピー
          </MenuItem>
          {moderation === undefined || isDeleted ? null : (
            <MenuItem className={styles.item} onAction={remove}>
              このレスを削除
            </MenuItem>
          )}
        </Menu>
      </Popover>
    </MenuTrigger>
  );
};
