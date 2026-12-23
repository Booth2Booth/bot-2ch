import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { Callout } from './index';
import '../_test/styles.css';

describe('Callout', () => {
  it('says its tone in words beside the title, so the colour is not the only sign', async () => {
    await render(
      <Callout tone="danger" toneLabel="注意" title="メンテナンス">
        止まります
      </Callout>,
    );
    await expect.element(page.getByRole('note', { name: '注意 メンテナンス' })).toBeVisible();
    await expect.element(page.getByText('注意', { exact: true })).toBeVisible();
    await expect.element(page.getByText('止まります')).toBeVisible();
  });

  it('is named by the tone alone without a title', async () => {
    await render(
      <Callout tone="info" toneLabel="情報">
        本文
      </Callout>,
    );
    await expect.element(page.getByRole('note', { name: '情報' })).toBeVisible();
  });

  it('draws a different icon for each tone, hidden from assistive technology', async () => {
    const screen = await render(
      <>
        <Callout tone="info" toneLabel="情報">
          a
        </Callout>
        <Callout tone="ok" toneLabel="完了">
          b
        </Callout>
        <Callout tone="danger" toneLabel="注意">
          c
        </Callout>
      </>,
    );
    const icons = [...screen.container.querySelectorAll('svg')];
    expect(new Set(icons.map((icon) => icon.innerHTML)).size).toBe(3);
    expect(icons.every((icon) => icon.getAttribute('aria-hidden') === 'true')).toBe(true);
  });

  it('is not a live region: a post is read when the reader gets to it', async () => {
    await render(
      <Callout tone="danger" toneLabel="注意">
        a
      </Callout>,
    );
    expect(page.getByRole('alert').elements()).toHaveLength(0);
    expect(page.getByRole('status').elements()).toHaveLength(0);
  });

  it('keeps line breaks and wraps a long word inside its box', async () => {
    await page.viewport(375, 800);
    await render(
      <Callout tone="info" toneLabel="情報" title={'x'.repeat(80)}>
        {`一行目\n${'y'.repeat(300)}`}
      </Callout>,
    );
    const note = page.getByRole('note').element();
    expect(note.scrollWidth).toBeLessThanOrEqual(note.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    expect(getComputedStyle(page.getByText('一行目').element()).whiteSpace).toBe('pre-line');
    await page.viewport(1280, 800);
  });
});
