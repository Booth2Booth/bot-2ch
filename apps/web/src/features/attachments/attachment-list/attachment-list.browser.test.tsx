import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { goneFile, imageAttachment, largeFile, videoAttachment } from '../../../server/attachment.fixture';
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
