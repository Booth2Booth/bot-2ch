import { afterEach, describe, expect, it } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { LONG_TITLE, MARKS, PostWith, elsewhere, here, spacesOf, tailGap } from './question-note.fixture';

/** The corners of a 44 px target around the link, 1 px inside: 8 px over its box, 12 px under it. */
const cornersOf = (link: Element): readonly (readonly [number, number])[] => {
  const { left, right, top, bottom } = link.getBoundingClientRect();
  const middle = (left + right) / 2;
  const reach = Math.max(right - left, 44) / 2 - 1;
  return [middle - reach, middle + reach].flatMap((x) => [top - 7, bottom + 11].map((y) => [x, y] as const));
};

const hit = ([x, y]: readonly [number, number]): Element | null => document.elementFromPoint(x, y)?.closest('a, button') ?? null;

const links = (): readonly Element[] => [...document.querySelectorAll('article > div:nth-child(2) :is(a, button)')];

afterEach(async () => page.viewport(1280, 800));

describe('QuestionNote under a finger', () => {
  it.each([320, 375])('gives every link at %i px a 44 px target that no other control reaches into', async (width) => {
    await page.viewport(width, 800);
    await render(<PostWith links={{ question: { kind: 'answered', answeredBy: [here(1), here(2), elsewhere(6), elsewhere(7, LONG_TITLE)] }, answers: [here(1), here(3)] }} />);
    await expect.element(page.getByText('回答済み', { exact: true })).toBeVisible();

    expect(matchMedia('(pointer: coarse)').matches).toBe(true);
    expect(links()).toHaveLength(6);
    expect(
      links().flatMap((link) =>
        cornersOf(link)
          .filter((corner) => hit(corner) !== link)
          .map((corner) => `${link.textContent} at ${corner.join()}`),
      ),
    ).toEqual([]);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
  });

  it.each([320, 375])('leaves the ⋯ of the post its whole target at %i px', async (width) => {
    await page.viewport(width, 800);
    await render(<PostWith links={{ answers: [elsewhere(1000, LONG_TITLE)] }} />);
    const menu = page.getByRole('button', { name: 'レス 1 の操作' });
    await expect.element(menu).toBeVisible();

    const { left, right, bottom } = menu.element().getBoundingClientRect();
    expect([left + 1, (left + right) / 2, right - 1].map((x) => hit([x, bottom - 1]))).toEqual([menu.element(), menu.element(), menu.element()]);
  });

  it.each([
    ['here', here(3)],
    ['elsewhere', elsewhere(12, LONG_TITLE)],
  ])('puts への回答 spacing.2 after a link that leads %s, on its line', async (_name, post) => {
    await page.viewport(375, 800);
    await render(<PostWith links={{ answers: [post] }} />);
    await expect.element(page.getByText('への回答', { exact: true })).toBeVisible();

    expect(tailGap()).toBeCloseTo(7.5, 0);
  });

  it.each(MARKS)('keeps %s as far from the date and the body as any other mark', async (_name, marks) => {
    await page.viewport(375, 800);
    const open = await render(<PostWith links={{ question: { kind: 'open' } }} />);
    await expect.element(page.getByRole('article')).toBeVisible();
    const expected = spacesOf();
    await open.unmount();
    await render(<PostWith links={marks} />);
    await expect.element(page.getByRole('article')).toBeVisible();

    expect(spacesOf()).toEqual(expected);
  });
});
