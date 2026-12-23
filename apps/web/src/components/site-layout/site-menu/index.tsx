import { iconButtonRow } from '@bot-2ch/ui/icon-button';
import { IconMenu, IconMenuItem, IconMenuLink, IconMenuSeparator } from '@bot-2ch/ui/icon-menu';
import { GlobeIcon, HotIcon, MenuIcon, SearchIcon } from '@bot-2ch/ui/icons';
import { useLocation, useRouter } from '@tanstack/react-router';
import { useCallback, useRef, useState } from 'react';
import { NotifyIcon, NotifyPanel, isUnanswered, needsAttention, notifyLabel, useNotify } from '../../../features/push/notify-panel';
import type { PushDeps } from '../../../features/push/run';
import * as styles from '../styles.css';

const PAGES = [
  { href: '/hot', label: '人気', icon: <HotIcon /> },
  { href: '/search', label: '検索', icon: <SearchIcon /> },
  { href: '/shared', label: '公開中のスレ', icon: <GlobeIcon /> },
] as const;

/** The site's menu: the pages, and this browser's notification setting, which opens in a popover at the same button. */
export const SiteMenu = ({ makePushDeps }: { readonly makePushDeps: () => PushDeps }) => {
  const router = useRouter();
  const pathname = useLocation({ select: (location) => location.pathname });
  const notify = useNotify(makePushDeps);
  const { state } = notify;
  const button = useRef<HTMLButtonElement>(null);
  const [isNotifyOpen, setNotifyOpen] = useState(false);
  const openNotify = useCallback(() => setNotifyOpen(true), []);
  // A menu item is no router Link: the router's preload on intent starts here instead.
  const preload = useCallback(
    async (isOpen: boolean) => {
      if (!isOpen) return;
      for (const { href } of PAGES) await router.preloadRoute({ to: href });
    },
    [router],
  );
  const attention = needsAttention(state);
  return (
    <nav className={iconButtonRow({ size: 'lg', edge: 'end' })} lang="en" aria-label="Site">
      <IconMenu
        aria-label={attention ? 'メニュー（通知: 要確認）' : 'メニュー'}
        lang="ja"
        size="lg"
        buttonRef={button}
        onOpenChange={preload}
        icon={
          <>
            <MenuIcon size={14} />
            {attention ? <span className={styles.dot} /> : null}
          </>
        }
      >
        {PAGES.map((page) => (
          <IconMenuLink key={page.href} {...page} isCurrent={pathname === page.href} />
        ))}
        {state.kind === 'unsupported' ? null : <IconMenuSeparator />}
        {state.kind === 'unsupported' ? null : <IconMenuItem label={notifyLabel(state)} icon={<NotifyIcon state={state} />} onAction={openNotify} isDisabled={isUnanswered(state)} />}
      </IconMenu>
      <NotifyPanel {...notify} triggerRef={button} isOpen={isNotifyOpen} onOpenChange={setNotifyOpen} />
    </nav>
  );
};
