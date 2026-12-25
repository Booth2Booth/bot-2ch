// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BAR_ID, TITLE_ID, titlePassed } from './title-passed';

const put = (id: string, bottom: number | undefined): void => {
  if (bottom === undefined) return;
  const element = document.createElement('div');
  element.id = id;
  element.getBoundingClientRect = () => new DOMRect(0, bottom, 0, 0);
  document.body.appendChild(element);
};

afterEach(() => {
  document.body.replaceChildren();
});

describe('titlePassed', () => {
  it.each([
    [120, 97, false],
    [97, 97, false],
    [96.5, 97, true],
    [-400, 97, true],
    [undefined, 97, false],
    [-400, undefined, false],
    [undefined, undefined, false],
  ])('a title ending at %s under a bar ending at %s: %s', (title, bar, passed) => {
    put(TITLE_ID, title);
    put(BAR_ID, bar);

    expect(titlePassed.getSnapshot()).toBe(passed);
  });

  it('tells on a scroll, until it is unsubscribed', () => {
    const onChange = vi.fn<() => void>();
    const unsubscribe = titlePassed.subscribe(onChange);
    window.dispatchEvent(new Event('scroll'));
    expect(onChange).toHaveBeenCalledOnce();

    unsubscribe();
    window.dispatchEvent(new Event('scroll'));
    expect(onChange).toHaveBeenCalledOnce();
  });
});
