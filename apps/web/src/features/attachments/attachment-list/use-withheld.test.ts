// @vitest-environment jsdom
import { cleanup, renderHook } from '@testing-library/react';
import { type ReactNode, createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_ID, SECOND_IMAGE_ID } from '../../../server/attachment.fixture';
import { DEFAULT_VIEW_POLICY, ViewPolicyProvider } from '../../share/view-policy';
import { type OnWithheld, useWithheld } from './use-withheld';

const URL_OF_IMAGE = `/s/token/files/${IMAGE_ID}`;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const setup = (answer: () => Promise<Response>, mayWithhold = true) => {
  const fetch = vi.fn<typeof globalThis.fetch>(answer);
  vi.stubGlobal('fetch', fetch);
  const onWithheld = vi.fn<OnWithheld>();
  const policy = { ...DEFAULT_VIEW_POLICY, fileURL: (id: string) => `/s/token/files/${id}`, mayWithhold };
  const wrapper = (page: { readonly children: ReactNode }) => createElement(ViewPolicyProvider, { ...page, policy });
  const hook = renderHook(({ id }) => useWithheld(id, onWithheld), { wrapper, initialProps: { id: IMAGE_ID } });
  return { fetch, onWithheld, hook };
};

const answering = (status: number) => async () => new Response(null, { status });

const image = (complete: boolean, naturalWidth: number) => Object.defineProperties(document.createElement('img'), { complete: { value: complete }, naturalWidth: { value: naturalWidth } });
const video = (error: unknown) => Object.defineProperty(document.createElement('video'), 'error', { value: error });

describe('useWithheld', () => {
  it('tells which file the host does not have, with a HEAD request to it', async () => {
    const { fetch, onWithheld, hook } = setup(answering(404));
    await hook.result.current.handleError();

    expect(hook.result.current.url).toBe(URL_OF_IMAGE);
    expect(fetch.mock.calls).toEqual([[URL_OF_IMAGE, { method: 'HEAD' }]]);
    expect(onWithheld.mock.calls).toEqual([[IMAGE_ID]]);
  });

  it('follows the file it is given', async () => {
    const { fetch, onWithheld, hook } = setup(answering(404));
    hook.rerender({ id: SECOND_IMAGE_ID });
    await hook.result.current.handleError();
    hook.result.current.mediaRef(video({ code: 4 }));

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([`/s/token/files/${SECOND_IMAGE_ID}`, `/s/token/files/${SECOND_IMAGE_ID}`]);
    expect(onWithheld.mock.calls[0]).toEqual([SECOND_IMAGE_ID]);
  });

  it('claims nothing at any other answer, or without one', async () => {
    const offline = async (): Promise<Response> => {
      throw new TypeError('offline');
    };
    for (const answer of [answering(200), answering(429), answering(503), offline]) {
      const { fetch, onWithheld, hook } = setup(answer);
      await hook.result.current.handleError();

      expect(fetch).toHaveBeenCalledTimes(1);
      expect(onWithheld).not.toHaveBeenCalled();
    }
  });

  it('asks nothing where every file is served', async () => {
    const { fetch, onWithheld, hook } = setup(answering(404), false);
    await hook.result.current.handleError();

    expect([fetch.mock.calls, onWithheld.mock.calls]).toEqual([[], []]);
  });

  it.each([
    ['an image that failed', image(true, 0), 1],
    ['an image that is still loading', image(false, 0), 0],
    ['an image that is being drawn', image(false, 640), 0],
    ['an image that was drawn', image(true, 640), 0],
    ['a video that failed', video({ code: 4 }), 1],
    ['a video without an error', video(null), 0],
    ['a video that knows no errors', video(undefined), 0],
    ['nothing, as it leaves the page', null, 0],
  ])('looks at what is there when the page is hydrated: %s', (_name, media, asked) => {
    const { fetch, hook } = setup(answering(404));
    hook.result.current.mediaRef(media);

    expect(fetch).toHaveBeenCalledTimes(asked);
  });
});
