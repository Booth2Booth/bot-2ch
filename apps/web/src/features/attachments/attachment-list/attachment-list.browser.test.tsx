import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { goneFile, hiddenImage, imageAttachment, largeFile, videoAttachment } from '../../../server/attachment.fixture';
import '../../../styles.css';
import { DEFAULT_VIEW_POLICY, ViewPolicyProvider } from '../../share/view-policy';
import { AttachmentList } from './index';

describe('AttachmentList retention in a browser', () => {
  it('Tab stops on the kept chip link only; the gone chip is text, and it is paler than the kept one', async () => {
    await render(<AttachmentList attachments={[largeFile, { ...goneFile, id: largeFile.id.replace(/9$/, 'A') as typeof largeFile.id }]} />);
    await userEvent.tab();
    await expect.element(page.getByRole('link')).toHaveFocus();
    await userEvent.tab();
    await expect.element(page.getByRole('link')).not.toHaveFocus();
    const kept = getComputedStyle(page.getByText('12/15 まで保存').element()).color;
    const gone = getComputedStyle(page.getByText(/削除されました/).element()).color;
    expect(gone).not.toBe(kept);
    await expect.element(page.getByText(/削除されました/)).toBeVisible();
  });
});

describe('the mark of an attachment for human readers, in a browser', () => {
  const svg = (width: number, height: number) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"/>`)}`;
  const policy = { ...DEFAULT_VIEW_POLICY, fileURL: () => svg(640, 480) };
  const loaded = async () => vi.waitFor(() => expect(document.querySelector('img')?.naturalWidth).toBeGreaterThan(0));
  const list = (attachments: Parameters<typeof AttachmentList>[0]['attachments']) => (
    <ViewPolicyProvider policy={policy}>
      <AttachmentList attachments={attachments} />
    </ViewPolicyProvider>
  );

  it('sits inside the top left corner, leaves the image its size, and lets a press through', async () => {
    const plain = await render(list([imageAttachment]));
    await loaded();
    const size = page.getByRole('button').element().getBoundingClientRect();
    await plain.rerender(list([{ ...imageAttachment, masked: true }]));
    const button = page.getByRole('button').element().getBoundingClientRect();
    const mark = page.getByText('人だけ').element().getBoundingClientRect();

    expect([button.width, button.height]).toEqual([size.width, size.height]);
    expect([mark.left > button.left, mark.top > button.top, mark.right < button.left + button.width / 2, mark.bottom < button.top + button.height / 2]).toEqual([true, true, true, true]);
    await userEvent.click(page.elementLocator(document.elementFromPoint(mark.left + 2, mark.top + 2) ?? document.body));
    await expect.element(page.getByRole('dialog')).toBeVisible();
    await expect.element(page.getByRole('dialog').getByText('人だけに表示')).toBeVisible();
  });

  it('keeps the mark of a tiny image off the next attachment', async () => {
    const tiny = { ...policy, fileURL: () => svg(8, 8) };
    await render(
      <ViewPolicyProvider policy={tiny}>
        <AttachmentList attachments={[{ ...imageAttachment, width: 8, height: 8, masked: true }, largeFile]} />
      </ViewPolicyProvider>,
    );
    await loaded();
    const mark = page.getByText('人だけ', { exact: true }).element().getBoundingClientRect();
    const item = page.getByRole('listitem').first().element().getBoundingClientRect();
    const next = page.getByRole('link').element().getBoundingClientRect();

    expect([mark.right <= item.right, mark.bottom <= item.bottom, mark.right < next.left]).toEqual([true, true, true]);
  });

  it('keeps a file beside a tall attachment at the top of the row', async () => {
    await render(list([imageAttachment, { ...largeFile, masked: true }]));
    await loaded();
    const image = page.getByRole('button').element().getBoundingClientRect();
    const mark = page.getByText('人だけ', { exact: true }).element().getBoundingClientRect();

    expect(mark.bottom).toBeLessThan(image.top + image.height / 2);
  });

  it('keeps every form inside a 375 px wide page', async () => {
    await page.viewport(375, 800);
    const long = { ...largeFile, filename: `${'long-name-'.repeat(12)}.gguf`, masked: true };
    await render(list([{ ...imageAttachment, masked: true }, { ...videoAttachment, masked: true }, long, hiddenImage]));

    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    for (const mark of page.getByText('人だけ', { exact: true }).elements()) expect(mark.getBoundingClientRect().right).toBeLessThanOrEqual(375);
    await page.viewport(1280, 800);
  });
});

describe('a file that the share host withholds, in a browser', () => {
  afterEach(() => vi.unstubAllGlobals());

  // Not a video, so the player fails by itself.
  const policy = { ...DEFAULT_VIEW_POLICY, fileURL: () => 'data:video/mp4;base64,AAAA', mayWithhold: true };
  const imagePolicy = { ...policy, fileURL: () => 'data:image/png;base64,AAAA' };

  it.each([
    [404, 0],
    [200, 1],
  ])('asks the host once the player failed: at %i, %i players are left', async (status, players) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status }));
    vi.stubGlobal('fetch', fetch);
    const { container } = await render(
      <ViewPolicyProvider policy={policy}>
        <AttachmentList attachments={[videoAttachment]} />
      </ViewPolicyProvider>,
    );

    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await vi.waitFor(() => expect(container.querySelectorAll('video')).toHaveLength(players));
    expect(page.getByText('このファイルは公開ページでは表示できません').elements()).toHaveLength(1 - players);
    expect(page.getByRole('link').elements()).toHaveLength(players);
  });

  it.each([
    [404, 0],
    [200, 1],
  ])('asks the host once an image failed: at %i, %i buttons are left', async (status, buttons) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status }));
    vi.stubGlobal('fetch', fetch);
    await render(
      <ViewPolicyProvider policy={imagePolicy}>
        <AttachmentList attachments={[imageAttachment]} />
      </ViewPolicyProvider>,
    );

    await vi.waitFor(() => expect(fetch).toHaveBeenCalled());
    await vi.waitFor(() => expect(page.getByRole('button').elements()).toHaveLength(buttons));
    expect(page.getByText('このファイルは公開ページでは表示できません').elements()).toHaveLength(1 - buttons);
  });
});
