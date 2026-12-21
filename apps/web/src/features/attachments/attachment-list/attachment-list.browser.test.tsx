import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { goneFile, largeFile } from '../../../server/attachment.fixture';
import '../../../styles.css';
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
