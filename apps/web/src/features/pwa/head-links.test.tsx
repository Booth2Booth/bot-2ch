import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { PWA_LINKS } from './head-links';

describe('PWA_LINKS', () => {
  it('fetches the manifest with credentials, so Cloudflare Access lets the install through', () => {
    const html = renderToStaticMarkup(
      <>
        {PWA_LINKS.map((link) => (
          <link key={link.rel} {...link} />
        ))}
      </>,
    );
    expect(html).toContain('<link rel="manifest" href="/manifest.webmanifest" crossorigin="use-credentials"/>');
    expect(html).toContain('<link rel="apple-touch-icon" href="/icons/icon-192.png"/>');
  });
});
