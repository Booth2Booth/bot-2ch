import { useRef } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { ReadingProgress } from './index';

// The bar follows the last post whose top is above the viewport's bottom edge, out of the thread's post count.

type Item = { readonly no: number } | { readonly gap: string };

/** Posts 400px tall (a gap marker 80px) in an <ol>, the way ThreadView lays them out. */
const Thread = ({ items, total }: { readonly items: readonly Item[]; readonly total: number }) => {
  const list = useRef<HTMLOListElement>(null);
  return (
    <>
      <ReadingProgress list={list} total={total} />
      <ol ref={list}>
        {items.map((item) =>
          'no' in item ? (
            <li key={item.no} aria-posinset={item.no} aria-setsize={total} data-testid={`post-${item.no}`}>
              <div className="reading-progress-test-post">post {item.no}</div>
            </li>
          ) : (
            <li key={item.gap} data-gap="" data-testid={item.gap}>
              <div className="reading-progress-test-gap">gap</div>
            </li>
          ),
        )}
      </ol>
    </>
  );
};

const posts = (from: number, to: number): readonly Item[] => Array.from({ length: to - from + 1 }, (_, index) => ({ no: from + index }));

const STYLE = '.reading-progress-test-post { height: 400px } .reading-progress-test-gap { height: 80px } body { margin: 0 }';

const setup = async (items: readonly Item[], total: number) => {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  return render(<Thread items={items} total={total} />);
};

const bar = () => page.getByRole('progressbar', { name: 'Reading progress' });

const scrollToTopOf = async (testID: string, offset = 0): Promise<void> => {
  const element = document.querySelector(`[data-testid="${testID}"]`);
  window.scrollTo({ top: (element?.getBoundingClientRect().top ?? 0) + window.scrollY + offset, behavior: 'instant' });
  await new Promise((resolve) => requestAnimationFrame(resolve));
};

afterEach(() => {
  window.scrollTo({ top: 0, behavior: 'instant' });
  for (const style of document.head.querySelectorAll('style')) if (style.textContent === STYLE) style.remove();
});

describe('ReadingProgress', () => {
  it('counts the posts whose top shows at the start of a long thread', async () => {
    await page.viewport(800, 1000);
    await setup(posts(1, 50), 50);
    // Posts 1-3 start at 0, 400 and 800: all above the 1000px bottom edge.
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '3');
    await expect.element(bar()).toHaveAttribute('aria-valuemax', '50');
    await expect.element(page.getByText('3 / 50')).toBeVisible();
  });

  it('grows as the reader scrolls down and reaches the count at the end', async () => {
    await page.viewport(800, 1000);
    await setup(posts(1, 50), 50);
    await scrollToTopOf('post-20');
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '22');
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '50');
    await expect.element(page.getByText('50 / 50')).toBeVisible();
  });

  it('a short thread reads as done from the start', async () => {
    await page.viewport(800, 1000);
    await setup(posts(1, 2), 2);
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '2');
  });

  it('a gap marker at the bottom edge counts up to the post before it', async () => {
    await page.viewport(800, 1000);
    // Posts 1-2 (0-800), the gap 3-97 (800-880), then post 98 at 880.
    await setup([...posts(1, 2), { gap: 'gap-3-97' }, ...posts(98, 100)], 100);
    await scrollToTopOf('post-1', 70);
    // The bottom edge is at 1070: post 98's top (880) is above it.
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '98');
    window.scrollTo({ top: 0, behavior: 'instant' });
    await page.viewport(800, 850);
    // Bottom edge 850: the gap's top (800) is above it, post 98's is not.
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '2');
  });

  it('follows a new post count', async () => {
    await page.viewport(800, 1000);
    const screen = await setup(posts(1, 2), 2);
    await screen.rerender(<Thread items={posts(1, 3)} total={3} />);
    await expect.element(bar()).toHaveAttribute('aria-valuenow', '3');
    await expect.element(page.getByText('3 / 3')).toBeVisible();
  });
});
