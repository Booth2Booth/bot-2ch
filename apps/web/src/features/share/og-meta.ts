import { SITE_NAME } from '../../config/site-name';
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH } from '../../server/services/og-image/size';
import { pageTitle } from '../route/page';

export type OGPage = { readonly origin: string; readonly token: string; readonly title: string };

/** The share page's link preview. No description: a place that shows the preview keeps it after the share is revoked. */
export const ogMeta = ({ origin, token, title }: OGPage) => {
  const url = `${origin}/s/${token}`;
  return [
    { property: 'og:type', content: 'website' },
    { property: 'og:site_name', content: SITE_NAME },
    { property: 'og:title', content: title },
    { property: 'og:url', content: url },
    { property: 'og:image', content: `${url}/og.png` },
    { property: 'og:image:type', content: 'image/png' },
    { property: 'og:image:width', content: String(OG_IMAGE_WIDTH) },
    { property: 'og:image:height', content: String(OG_IMAGE_HEIGHT) },
    { property: 'og:image:alt', content: pageTitle(title) },
    { name: 'twitter:card', content: 'summary_large_image' },
  ];
};
