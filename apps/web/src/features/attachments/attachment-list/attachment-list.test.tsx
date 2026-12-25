// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FILE_ID, IMAGE_ID, SECOND_IMAGE_ID, VIDEO_ID, fileAttachment, goneFile, hiddenImage, imageAttachment, largeFile, videoAttachment } from '../../../server/attachment.fixture';
import { DEFAULT_VIEW_POLICY, ViewPolicyProvider, type ViewPolicy } from '../../share/view-policy';
import { AttachmentList } from './index';

// jsdom has no CSS.escape; react-aria's overlays use it.
globalThis.CSS = { escape: (value: string) => value } as typeof CSS;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('an attachment for human readers', () => {
  it('names the mark in the button of an image, and shows it', () => {
    render(<AttachmentList attachments={[{ ...imageAttachment, masked: true }]} />);
    const button = screen.getByRole('button', { name: 'Open image: cat.png（人だけに表示）' });

    expect(button.textContent).toBe('人だけ');
  });

  it('says so in the opened gallery, for that image only', () => {
    const dog = { ...imageAttachment, id: SECOND_IMAGE_ID, filename: 'dog.png' };
    render(<AttachmentList attachments={[{ ...imageAttachment, masked: true }, dog]} />);
    fireEvent.click(screen.getByRole('button', { name: /cat\.png/ }));

    expect(screen.getByRole('dialog', { name: 'cat.png' }).textContent).toContain('人だけに表示');
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(screen.getByRole('dialog', { name: 'dog.png' }).textContent).not.toContain('人だけ');
  });

  it.each([
    ['a video', videoAttachment],
    ['a file', fileAttachment],
    ['a large file', largeFile],
    ['a deleted file', goneFile],
  ])('marks %s, and only when masked', (_name, attachment) => {
    const { container, rerender } = render(<AttachmentList attachments={[{ ...attachment, masked: true }]} />);
    expect(container.textContent).toContain('人だけ');
    rerender(<AttachmentList attachments={[attachment]} />);
    expect(container.textContent).not.toContain('人だけ');
  });

  it.each([
    ['image', '画像'],
    ['video', '動画'],
    ['file', 'ファイル'],
  ] as const)('tells a reader who does not get it the kind (%s) and size, with nothing to press', (of, label) => {
    const { container } = render(<AttachmentList attachments={[{ ...hiddenImage, of }]} />);

    expect(container.textContent).toBe(`${label}1.2 KBこの添付は人だけに表示されます`);
    expect(container.querySelector('a, button, img, video')).toBeNull();
  });

  it('tells a public page that it is not shown there, without a size', () => {
    const { bytes: _bytes, ...shared } = hiddenImage;
    const { container } = render(
      <ViewPolicyProvider policy={{ ...DEFAULT_VIEW_POLICY, mayWithhold: true }}>
        <AttachmentList attachments={[shared]} />
      </ViewPolicyProvider>,
    );

    expect(container.textContent).toBe('画像この添付は公開ページでは表示できません');
  });
});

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

  it('names a file and a video without a size when the size is not told (the share host)', () => {
    const untold = [videoAttachment, fileAttachment, goneFile].map(({ bytes: _bytes, sha256: _sha256, ...shown }) => shown);
    const { container } = render(<AttachmentList attachments={untold} />);

    expect(screen.getByRole('link', { name: 'Download: demo.mp4' }).textContent).toBe('demo.mp4⬇');
    expect(container.textContent).toContain(`HTML${fileAttachment.filename}`);
    expect(container.textContent).not.toMatch(/NaN|undefined|\d B|[KMG]B/);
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

  it.each([
    ['file', fileAttachment, FILE_ID],
    ['large file', { ...largeFile, id: FILE_ID }, FILE_ID],
    ['video', videoAttachment, VIDEO_ID],
  ])('has the server name the download of a masked %s: WebKit does not say where an <a download> comes from', (_kind, attachment, id) => {
    render(<AttachmentList attachments={[{ ...attachment, masked: true }]} />);
    const link = screen.getByRole('link');
    expect([link.getAttribute('href'), link.hasAttribute('download')]).toEqual([`/files/${id}?download`, false]);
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

describe('AttachmentList on a page whose host may withhold a file', () => {
  const NOTE = 'このファイルは公開ページでは表示できません';
  const policy: ViewPolicy = { ...DEFAULT_VIEW_POLICY, fileURL: (id) => `/s/token/files/${id}`, mayWithhold: true };

  const answering = (status: number) => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => new Response(null, { status }));
    vi.stubGlobal('fetch', fetch);
    return fetch;
  };

  const show = (attachment: typeof imageAttachment | typeof videoAttachment | typeof fileAttachment, shown = policy, ...others: readonly (typeof imageAttachment)[]) =>
    render(
      <ViewPolicyProvider policy={shown}>
        <AttachmentList attachments={[attachment, ...others]} />
      </ViewPolicyProvider>,
    ).container;

  const failIn = (container: HTMLElement) => {
    const video = container.querySelector('video');
    if (video !== null) fireEvent.error(video);
  };

  it('says so in the place of a video that the host does not have, without a link', async () => {
    const fetch = answering(404);
    const container = show(videoAttachment);
    failIn(container);

    expect((await screen.findByText(NOTE)).closest('li')?.textContent).toBe(`MP4demo.mp438.2 MB${NOTE}`);
    expect(container.querySelector('video, a')).toBeNull();
    expect(fetch.mock.calls).toEqual([[`/s/token/files/${VIDEO_ID}`, { method: 'HEAD' }]]);
  });

  it('says so for a video that failed before the page was hydrated', async () => {
    answering(404);
    // jsdom has no MediaError of its own.
    Object.defineProperty(HTMLMediaElement.prototype, 'error', { configurable: true, value: { code: 4 } });
    show(videoAttachment);

    expect(await screen.findByText(NOTE)).toBeDefined();
    Reflect.deleteProperty(HTMLMediaElement.prototype, 'error');
  });

  it.each([200, 429, 503])('keeps the player and the download when the host answers %i: the browser may lack the codec', async (status) => {
    const fetch = answering(status);
    const container = show(videoAttachment);
    failIn(container);

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect([container.querySelectorAll('video, a').length, screen.queryByText(NOTE)]).toEqual([2, null]);
  });

  it('keeps the player when the host cannot be reached', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(async () => {
      throw new TypeError('offline');
    });
    vi.stubGlobal('fetch', fetch);
    const container = show(videoAttachment);
    failIn(container);

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect(container.querySelector('video')).not.toBeNull();
  });

  const dog = { ...imageAttachment, id: SECOND_IMAGE_ID, filename: 'dog.png', alt: 'a dog' };
  const failImage = (name: string) => fireEvent.error(screen.getByRole('img', { name }));

  it('says so in the place of an image that the host does not have, and leaves it out of the gallery', async () => {
    const fetch = answering(404);
    const container = show(imageAttachment, policy, dog);
    failImage('a cat');

    expect((await screen.findByText(NOTE)).closest('li')?.textContent).toMatch(new RegExp(`^PNGcat\\.png.*${NOTE}$`));
    expect(fetch.mock.calls).toEqual([[`/s/token/files/${IMAGE_ID}`, { method: 'HEAD' }]]);
    expect([container.querySelectorAll('img').length, screen.queryByRole('button', { name: 'Open image: cat.png' })]).toEqual([1, null]);
    fireEvent.click(screen.getByRole('button', { name: 'Open image: dog.png' }));
    expect(screen.getByRole('dialog', { name: 'dog.png' }).textContent).toContain('1 / 1');
  });

  it('says so for an image that failed before the page was hydrated', async () => {
    answering(404);
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    show(imageAttachment);

    expect(await screen.findByText(NOTE)).toBeDefined();
  });

  it('asks nothing about an image that is still loading or was drawn', () => {
    const fetch = answering(404);
    show(imageAttachment);
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(640);
    show(dog);

    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([200, 429, 503])('keeps an image that failed when the host answers %i', async (status) => {
    const fetch = answering(status);
    show(imageAttachment);
    failImage('a cat');

    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    await Promise.resolve();
    expect([screen.queryByText(NOTE), screen.getAllByRole('button').length]).toEqual([null, 1]);
  });

  it('says so at once for a file of a type that the host never sends, and links the others', () => {
    const movie = show({ ...fileAttachment, filename: 'IMG_1.MOV', mime: 'video/quicktime' });
    expect(movie.textContent).toBe(`MOVIMG_1.MOV99 B${NOTE}`);
    expect(movie.querySelector('a')).toBeNull();

    expect(show(fileAttachment).querySelector('a')).not.toBeNull();
  });

  it('changes nothing on the main host', () => {
    const fetch = answering(404);
    const container = show(videoAttachment, DEFAULT_VIEW_POLICY);
    failIn(container);
    show(imageAttachment, DEFAULT_VIEW_POLICY);
    failImage('a cat');
    expect(fetch).not.toHaveBeenCalled();
    expect(container.querySelectorAll('video, a')).toHaveLength(2);

    expect(show({ ...fileAttachment, mime: 'video/quicktime' }, DEFAULT_VIEW_POLICY).querySelector('a')).not.toBeNull();
  });
});
