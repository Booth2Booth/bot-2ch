// @vitest-environment jsdom
import type { Post, PostNo } from '@bot-2ch/domain/model';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { deletedPost, THREAD_ID, visiblePost } from '../../../server/domain.fixture';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import type { ReplyAnchorComponent } from '../../markdown/post-markdown';
import { PostItem } from './index';

afterEach(cleanup);

const Anchor: ReplyAnchorComponent = ({ no, children }) => <a href={`#res-${no}`}>{children}</a>;

const corrected = (...nos: readonly number[]): Post =>
  visiblePost.state.kind === 'visible' ? { ...visiblePost, state: { ...visiblePost.state, attachments: [], correctedBy: nos.map((n) => n as PostNo) } } : visiblePost;

const renderPost = (post: Post) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ApiClientProvider client={createApiClient(async () => Response.json({}))}>
        <PostItem threadID={THREAD_ID} post={post} anchor={Anchor} variant="preview" highlightChars={0} />
      </ApiClientProvider>
    </QueryClientProvider>,
  );

describe('PostItem', () => {
  it('links the posts that correct it, above a body it still shows', () => {
    renderPost(corrected(5, 7));

    const note = screen.getByText(/^Corrected by/);
    expect(note.textContent).toBe('Corrected by >>5 >>7');
    expect(screen.getByRole('link', { name: '>>5' }).getAttribute('href')).toBe('#res-5');
    expect(screen.getByRole('link', { name: '>>7' }).getAttribute('href')).toBe('#res-7');
    expect(note.compareDocumentPosition(screen.getByText(/^hello/)) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
  });

  it('keeps the note out of the header that names the article', () => {
    renderPost(corrected(5));

    expect(screen.getByRole('article').getAttribute('aria-labelledby')).toBe(screen.getByText('名無し').closest('header')?.id);
    expect(screen.getByText('名無し').closest('header')?.textContent).not.toContain('Corrected');
  });

  it.each([
    ['a post nobody corrected', corrected()],
    ['a deleted post', deletedPost],
  ])('says nothing on %s', (_name, post) => {
    renderPost(post);

    expect(screen.queryByText(/^Corrected by/)).toBeNull();
  });
});
