// @vitest-environment jsdom
import type { Post } from '@bot-2ch/domain/model';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IMAGE_ID } from '../../../server/attachment.fixture';
import { THREAD_ID, thread, visiblePost } from '../../../server/domain.fixture';
import type { ApiFetch } from '../../api/client';
import { SharePage, ShareNotFound } from './index';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCdE';

const mentioning: Post = {
  ...visiblePost,
  state: visiblePost.state.kind === 'visible' ? { ...visiblePost.state, body: { kind: 'full', markdown: `hi @◆AbCdEfGhIj ![cat](/files/${IMAGE_ID})`, chars: 20, textChars: 20 } } : visiblePost.state,
};
const head = { thread: { ...thread, postCount: 1 }, posts: [mentioning], nextAfterNo: null, nextBeforeNo: null };

class NoSocket {
  static opened = 0;
  constructor() {
    NoSocket.opened += 1;
  }
}

beforeEach(() => {
  NoSocket.opened = 0;
  vi.stubGlobal('WebSocket', NoSocket);
  vi.stubGlobal('ResizeObserver', undefined);
  vi.stubGlobal('IntersectionObserver', undefined);
  window.matchMedia = (query: string) => ({ matches: false, media: query }) as MediaQueryList;
  Element.prototype.scrollIntoView = () => undefined;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('SharePage', () => {
  it('shows the thread from the loaded head page without a read or a socket, with share-host files and trips as text', async () => {
    const fetch = vi.fn<ApiFetch>(async () => new Response('{}', { status: 500 }));
    const { container } = render(<SharePage token={TOKEN} shared={{ threadID: THREAD_ID, title: thread.title, head }} fetch={fetch} />);
    expect(await screen.findByRole('heading', { level: 1, name: thread.title })).toBeTruthy();
    expect(container.querySelector('main')).not.toBeNull();
    const images = [...container.querySelectorAll('img')].map((img) => img.getAttribute('src'));
    expect(images.length).toBeGreaterThan(0);
    expect(images.every((src) => src === `/s/${TOKEN}/files/${IMAGE_ID}`)).toBe(true);
    expect(container.querySelector('a[href^="/trips/"]')).toBeNull();
    expect(screen.getAllByText('@◆AbCdEfGhIj').length).toBeGreaterThan(0);
    expect([fetch.mock.calls.length, NoSocket.opened]).toEqual([0, 0]);
  });
});

describe('ShareNotFound', () => {
  it('says the link is not shared, without a way into the board', () => {
    render(<ShareNotFound />);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('This link is not shared');
    expect(screen.queryByRole('link')).toBeNull();
  });
});
