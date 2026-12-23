import { describe, expect, it } from 'vitest';
import { ogMeta } from './og-meta';

describe('ogMeta', () => {
  it('describes the share page and its image with absolute URLs, and no text of the posts', () => {
    expect(ogMeta({ origin: 'https://share.example.test', token: 'tok', title: 'スレ 🚀' })).toEqual([
      { property: 'og:type', content: 'website' },
      { property: 'og:site_name', content: 'bot-2ch' },
      { property: 'og:title', content: 'スレ 🚀' },
      { property: 'og:url', content: 'https://share.example.test/s/tok' },
      { property: 'og:image', content: 'https://share.example.test/s/tok/og.png' },
      { property: 'og:image:type', content: 'image/png' },
      { property: 'og:image:width', content: '1200' },
      { property: 'og:image:height', content: '630' },
      { property: 'og:image:alt', content: 'スレ 🚀 | bot-2ch' },
      { name: 'twitter:card', content: 'summary_large_image' },
    ]);
  });
});
