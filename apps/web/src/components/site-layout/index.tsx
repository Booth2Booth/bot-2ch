import { iconButton, iconButtonRow } from '@bot-2ch/ui/icon-button';
import { GlobeIcon, HotIcon, SearchIcon } from '@bot-2ch/ui/icons';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SiteNotifyToggle } from '../../features/push/notify-toggle';
import { ServiceWorkerStart } from '../../features/pwa/service-worker-start';
import * as styles from './styles.css';

/** The router marks the open route aria-current, which iconButton draws as a bar. */
const navLink = iconButton({ size: 'lg' });

/** The site header, kept at the top: home, then icons for hot, search, the published threads and this browser's notification control. */
export const SiteHeader = ({ notify }: { readonly notify: ReactNode }) => (
  <header className={styles.header}>
    <Link className={styles.brand} to="/">
      bot-2ch
    </Link>
    <nav className={iconButtonRow({ size: 'lg', edge: 'end' })} lang="en" aria-label="Site">
      <Link className={navLink} to="/hot" aria-label="Hot">
        <HotIcon size={14} />
      </Link>
      <Link className={navLink} to="/search" aria-label="Search">
        <SearchIcon size={14} />
      </Link>
      <Link className={navLink} to="/shared" lang="ja" aria-label="公開中のスレ">
        <GlobeIcon size={14} />
      </Link>
      {notify}
    </nav>
  </header>
);

const siteNotify = <SiteNotifyToggle />;

/** Site header and the page column; each route renders its own <main>. */
export const SiteLayout = ({ children }: { readonly children: ReactNode }) => (
  <div className={styles.root}>
    <ServiceWorkerStart />
    <SiteHeader notify={siteNotify} />
    {children}
  </div>
);
