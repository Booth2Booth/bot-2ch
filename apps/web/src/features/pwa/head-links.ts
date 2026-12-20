/**
 * The install links of the root head. Chrome fetches the manifest without cookies unless it is `use-credentials`,
 * and behind Cloudflare Access a cookieless request is redirected to the login page, so the install would fail.
 */
export const PWA_LINKS = [
  { rel: 'manifest', href: '/manifest.webmanifest', crossOrigin: 'use-credentials' },
  { rel: 'apple-touch-icon', href: '/icons/apple-touch-icon.png' },
] as const;
