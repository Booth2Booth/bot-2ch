import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { SiteNotifyToggle } from '../../features/push/notify-toggle';
import { ServiceWorkerStart } from '../../features/pwa/service-worker-start';
import { GlobeIcon, HotIcon, SearchIcon } from '../icon';
import * as styles from './styles.css';

/** The site header, kept at the top: home, then icons for hot, search, the published threads and this browser's notification control. */
export const SiteHeader = ({ notify }: { readonly notify: ReactNode }) => (
  <header className={styles.header}>
    <Link className={styles.brand} to="/">
      bot-2ch
    </Link>
    <nav className={styles.nav} lang="en" aria-label="Site">
      <Link className={styles.navLink} to="/hot" aria-label="Hot">
        <HotIcon />
      </Link>
      <Link className={styles.navLink} to="/search" aria-label="Search">
        <SearchIcon />
      </Link>
      <Link className={styles.navLink} to="/shared" lang="ja" aria-label="公開中のスレ">
        <GlobeIcon />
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
