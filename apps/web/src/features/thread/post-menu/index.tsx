import type { PostNo } from '@bot-2ch/domain/model';
import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { IconMenu, IconMenuItem } from '@bot-2ch/ui/icon-menu';
import { LinkIcon, TrashIcon } from '@bot-2ch/ui/icons';
import { useCallback } from 'react';
import { useModeration } from '../../moderation/thread-moderation';
import { useReportLink } from '../link-notice';
import { browserLinkDeps, copyLink, postURL } from '../share';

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
    <div className={iconButtonRow({ edge: 'end' })}>
      <IconMenu aria-label={`レス ${no} の操作`}>
        <IconMenuItem label="このレスのリンクをコピー" icon={<LinkIcon />} onAction={copy} />
        {moderation === undefined || isDeleted ? null : <IconMenuItem label="このレスを削除" icon={<TrashIcon />} onAction={remove} />}
      </IconMenu>
    </div>
  );
};
