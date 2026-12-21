import { useMatches } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { isBare } from '../../features/route/bare';
import { BareLayout } from '../bare-layout';
import { SiteLayout } from '../site-layout';

/** The site around the page, or only the site's name around a bare one (the share page and its not-found). */
export const PageLayout = ({ children }: { readonly children: ReactNode }) => {
  const bare = useMatches({ select: isBare });
  return bare ? <BareLayout>{children}</BareLayout> : <SiteLayout>{children}</SiteLayout>;
};
