import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { LONG_TITLE, PostWith, elsewhere, here } from './question-note.fixture';

afterEach(async () => page.viewport(1280, 800));

describe('QuestionNote under a finger', () => {
  it.each([320, 375])('gives every link at %i px a 44 px target of its own', async (width) => {
    await page.viewport(width, 800);
    await render(<PostWith links={{ question: { kind: 'answered', answeredBy: [here(2), here(25), elsewhere(6), elsewhere(7, LONG_TITLE)] }, answers: [here(1)] }} />);
    await expect.element(page.getByText('回答済み', { exact: true })).toBeVisible();

    const links = [page.getByText('回答済み', { exact: true }), page.getByText('への回答', { exact: true })].flatMap((label) => [
      ...(label.element().closest('p')?.querySelectorAll('a, button') ?? []),
    ]);
    const rects = links.map((link) => link.getBoundingClientRect());

    expect(rects).toHaveLength(5);
    expect(rects.filter((rect) => rect.width < 44 || rect.height < 44)).toEqual([]);
    const overlaps = rects.flatMap((a, i) => rects.slice(i + 1).filter((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom));
    expect(overlaps).toEqual([]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });
});
