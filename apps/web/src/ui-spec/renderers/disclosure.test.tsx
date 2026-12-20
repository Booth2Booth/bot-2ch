// @vitest-environment node
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DisclosureRenderer } from './disclosure';

// Opening and closing needs hydration: the server draws the summary and the folded panel (hidden="until-found").
describe('DisclosureRenderer on the server', () => {
  it('draws a closed Disclosure with its summary, and keeps the children in the HTML', () => {
    const html = renderToString(
      <DisclosureRenderer props={{ summary: '今日のログ' }}>
        <p>9時に起床</p>
      </DisclosureRenderer>,
    );

    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('今日のログ');
    expect(html).toContain('<p>9時に起床</p>');
  });

  it('draws an open Disclosure expanded', () => {
    const html = renderToString(
      <DisclosureRenderer props={{ summary: '今日のログ', open: true }}>
        <p>9時に起床</p>
      </DisclosureRenderer>,
    );

    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('<p>9時に起床</p>');
  });

  it('uses the nested header level for a Disclosure inside a Disclosure', () => {
    const html = renderToString(
      <DisclosureRenderer props={{ summary: '外', open: true }}>
        <DisclosureRenderer props={{ summary: '中' }}>
          <p>本文</p>
        </DisclosureRenderer>
      </DisclosureRenderer>,
    );

    expect(html.match(/data-level="(\d)"/g)).toEqual(['data-level="1"', 'data-level="2"']);
  });
});
