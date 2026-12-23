import { IconMenu, IconMenuItem, IconMenuSeparator } from '@bot-2ch/ui/icon-menu';
import { GlobeIcon, GlobeOffIcon, LinkIcon, TrashIcon } from '@bot-2ch/ui/icons';
import { useCallback } from 'react';
import { useModeration } from '../../moderation/thread-moderation';
import { RevokeDialog, type ShareControl, isUnread, modeOf, urlOf, useCopyPublicURL } from '../share-control';
import * as styles from './styles.css';

/** Where the menu may still come (the share status is unread): 共有 and the title stay put when it does. */
const MenuPlace = ({ state }: Pick<ShareControl, 'state'>) => (isUnread(state) ? <span className={styles.place} /> : null);

type ThreadMenuItemsProps = { readonly control: ShareControl; readonly remove: (() => void) | undefined };

/** The thread's ⋯ menu: 公開URLをコピー and 公開をやめる, or 外部に公開 (which also copies the public URL), and an admin's スレを削除. */
const PublishableMenu = ({ control: { state, dispatch }, remove }: ThreadMenuItemsProps) => {
  const mode = modeOf(state);
  const copy = useCopyPublicURL(urlOf(state));
  // The automaton starts the clipboard write inside this call, which is inside the press.
  const publish = useCallback(() => dispatch({ kind: 'pressed', button: 'publish' }), [dispatch]);
  const revoke = useCallback(() => dispatch({ kind: 'pressed', button: 'revoke' }), [dispatch]);
  if (mode === 'hidden' && remove === undefined) return <MenuPlace state={state} />;
  return (
    <>
      <IconMenu aria-label="スレの操作" size="lg" isPending={state.kind === 'publishing' || state.kind === 'refreshing'}>
        {mode === 'private' ? <IconMenuItem label="外部に公開" icon={<GlobeIcon />} onAction={publish} /> : null}
        {mode === 'public' ? <IconMenuItem label="公開URLをコピー" icon={<LinkIcon />} onAction={copy} /> : null}
        {mode === 'public' ? <IconMenuItem label="公開をやめる" icon={<GlobeOffIcon />} onAction={revoke} /> : null}
        {mode === 'hidden' || remove === undefined ? null : <IconMenuSeparator />}
        {remove === undefined ? null : <IconMenuItem label="スレを削除" icon={<TrashIcon />} onAction={remove} />}
      </IconMenu>
      <RevokeDialog state={state} dispatch={dispatch} />
    </>
  );
};

/** Nothing where the page cannot publish (the share page), which has no admin controls either. */
export const ThreadMenu = ({ control }: { readonly control: ShareControl | undefined }) => {
  const remove = useModeration()?.deleteThread;
  return control === undefined ? null : <PublishableMenu control={control} remove={remove} />;
};
