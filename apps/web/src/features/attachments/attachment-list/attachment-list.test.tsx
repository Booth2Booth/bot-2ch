// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { FILE_ID, IMAGE_ID, SECOND_IMAGE_ID, VIDEO_ID, fileAttachment, goneFile, imageAttachment, largeFile, videoAttachment } from '../../../server/attachment.fixture';
import { DEFAULT_VIEW_POLICY, ViewPolicyProvider, type ViewPolicy } from '../../share/view-policy';
import { AttachmentList } from './index';

// jsdom has no CSS.escape; react-aria's overlays use it.
globalThis.CSS = { escape: (value: string) => value } as typeof CSS;

afterEach(cleanup);

describe('AttachmentList', () => {
  it('renders nothing without attachments', () => {
    const { container } = render(<AttachmentList attachments={[]} />);
    expect(container.innerHTML).toBe('');
  });

  it('shows an image inline, lazy and sized, as a button that opens it', () => {
    render(<AttachmentList attachments={[imageAttachment]} />);
    const image = screen.getByRole('img', { name: 'a cat' });
    expect([image.getAttribute('src'), image.getAttribute('width'), image.getAttribute('height'), image.getAttribute('loading')]).toEqual([`/files/${IMAGE_ID}`, '640', '480', 'lazy']);
    expect(screen.getByRole('button', { name: 'Open image: cat.png' })).toBeDefined();
    expect(screen.queryByRole('link', { name: 'Open image: cat.png' })).toBeNull();
  });

  it("opens the post's images in one gallery, leaving videos and files out", () => {
    const dog = { ...imageAttachment, id: SECOND_IMAGE_ID, filename: 'dog.png', alt: 'a dog' };
    render(<AttachmentList attachments={[imageAttachment, videoAttachment, dog, fileAttachment]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Open image: cat.png' }));
    const dialog = screen.getByRole('dialog', { name: 'cat.png' });
    expect(dialog.textContent).toContain('1 / 2');
    expect(screen.getByRole('link', { name: /Open original/ }).getAttribute('href')).toBe(`/files/${IMAGE_ID}`);
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(screen.getByRole('dialog', { name: 'dog.png' }).textContent).toContain('2 / 2');
  });

  it('uses an empty alt for an image without one', () => {
    const { container } = render(<AttachmentList attachments={[{ ...imageAttachment, alt: null }]} />);
    expect(container.querySelector('img')?.getAttribute('alt')).toBe('');
  });

  it('shows a file as a download chip with kind, name and size', () => {
    render(<AttachmentList attachments={[fileAttachment]} />);
    const chip = screen.getByRole('link');
    expect(chip.getAttribute('href')).toBe(`/files/${FILE_ID}`);
    expect(chip.getAttribute('download')).toBe(fileAttachment.filename);
    expect(chip.textContent).toBe(`HTML${fileAttachment.filename}99 B`);
  });

  it('plays a video in place: controls, metadata only, inline on phones, never autoplay', () => {
    const { container } = render(<AttachmentList attachments={[videoAttachment]} />);
    const video = container.querySelector('video');
    expect([
      video?.getAttribute('src'),
      video?.hasAttribute('controls'),
      video?.getAttribute('preload'),
      video?.hasAttribute('playsinline'),
      video?.hasAttribute('autoplay'),
      video?.getAttribute('width'),
      video?.getAttribute('height'),
      video?.getAttribute('aria-label'),
    ]).toEqual([`/files/${VIDEO_ID}`, true, 'metadata', true, false, '1280', '720', 'Video: demo.mp4']);
  });

  it('offers the video as a download below the player, with its name and size', () => {
    render(<AttachmentList attachments={[videoAttachment]} />);
    const link = screen.getByRole('link', { name: 'Download: demo.mp4 (38.2 MB)' });
    expect([link.getAttribute('href'), link.getAttribute('download'), link.textContent]).toEqual([`/files/${VIDEO_ID}`, 'demo.mp4', 'demo.mp4 (38.2 MB)⬇']);
    expect(link.closest('figcaption')?.previousElementSibling?.tagName).toBe('VIDEO');
  });

  it('lets a video without a known size size itself', () => {
    const { container } = render(<AttachmentList attachments={[{ ...videoAttachment, width: null, height: null }]} />);
    const video = container.querySelector('video');
    expect([video?.hasAttribute('width'), video?.hasAttribute('height')]).toEqual([false, false]);
  });

  it('labels the list', () => {
    render(<AttachmentList attachments={[imageAttachment, videoAttachment, fileAttachment]} />);
    expect(screen.getByRole('list', { name: 'Attachments' }).children).toHaveLength(3);
  });

  describe('a large attachment kept for a while', () => {
    it('says until when it is kept, under the chip link, in the display zone', () => {
      render(<AttachmentList attachments={[largeFile]} />);
      // 1_702_592_000_000 is 2023-12-14T22:13:20Z: 12/15 in Tokyo.
      const note = screen.getByText(/まで保存/);
      expect(note.textContent).toBe('12/15 まで保存');
      expect(screen.getByRole('link').textContent).toBe('GGUFmodel-q4.gguf15.7 GB');
      expect(note.closest('a')).toBeNull();
    });

    it('adds no line to an attachment that is kept for good', () => {
      render(<AttachmentList attachments={[fileAttachment, imageAttachment, videoAttachment]} />);
      expect(screen.queryByText(/まで保存/)).toBeNull();
    });
  });

  describe('a large attachment that is gone', () => {
    it('is a chip without a link, with when it was deleted', () => {
      render(<AttachmentList attachments={[goneFile]} />);
      // goneAt is an hour after retainUntil: 12/15 23:13 in Tokyo.
      const chip = screen.getByRole('listitem');
      expect(chip.textContent).toBe('GGUFmodel-q4.gguf15.7 GB保存期間（30 日）を過ぎたため削除されました（12/15）');
      expect(screen.queryByRole('link')).toBeNull();
      expect(chip.querySelector('[data-gone]')).not.toBeNull();
    });

    it('shows a gone image and a gone video as the same chip, not a broken preview', () => {
      const gone = { kind: 'gone', goneAt: 1_702_592_000_000 + 3_600_000 } as const;
      const { container } = render(
        <AttachmentList
          attachments={[
            { ...imageAttachment, state: gone },
            { ...videoAttachment, state: gone },
          ]}
        />,
      );
      expect(container.querySelector('img, video')).toBeNull();
      expect(screen.queryByRole('button')).toBeNull();
      expect(screen.queryByRole('link')).toBeNull();
      expect(screen.getAllByText(/削除されました/)).toHaveLength(2);
    });

    it('leaves a gone image out of the gallery', () => {
      const gone = { ...imageAttachment, id: SECOND_IMAGE_ID, filename: 'old.png', state: { kind: 'gone', goneAt: 1 } } as const;
      render(<AttachmentList attachments={[imageAttachment, gone]} />);
      fireEvent.click(screen.getByRole('button', { name: 'Open image: cat.png' }));
      expect(screen.getByRole('dialog', { name: 'cat.png' }).textContent).toContain('1 / 1');
    });
  });
});

describe('AttachmentList under a view policy', () => {
  const policy: ViewPolicy = { ...DEFAULT_VIEW_POLICY, fileURL: (id) => `/s/token/files/${id}`, tripLinks: false, live: false };

  it('takes every file URL from the policy: image, gallery original, video, its download and a file chip', () => {
    const { container } = render(
      <ViewPolicyProvider policy={policy}>
        <AttachmentList attachments={[imageAttachment, videoAttachment, fileAttachment]} />
      </ViewPolicyProvider>,
    );
    expect(container.querySelector('img')?.getAttribute('src')).toBe(`/s/token/files/${IMAGE_ID}`);
    expect(container.querySelector('video')?.getAttribute('src')).toBe(`/s/token/files/${VIDEO_ID}`);
    expect(screen.getByRole('link', { name: /Download: demo.mp4/ }).getAttribute('href')).toBe(`/s/token/files/${VIDEO_ID}`);
    expect(container.querySelector(`a[download="${fileAttachment.filename}"]`)?.getAttribute('href')).toBe(`/s/token/files/${FILE_ID}`);
    fireEvent.click(screen.getByRole('button', { name: 'Open image: cat.png' }));
    expect(screen.getByRole('link', { name: /Open original/ }).getAttribute('href')).toBe(`/s/token/files/${IMAGE_ID}`);
  });

  it('takes the policy for a large file chip too', () => {
    render(
      <ViewPolicyProvider policy={policy}>
        <AttachmentList attachments={[{ ...largeFile, id: FILE_ID }]} />
      </ViewPolicyProvider>,
    );
    expect(screen.getByRole('link').getAttribute('href')).toBe(`/s/token/files/${FILE_ID}`);
  });
});
