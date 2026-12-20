import { describe, expect, it, vi } from 'vitest';
import { createReadingPosition, type ReadingHost, type ReadingItem } from './store';

// Node-side fakes shaped like the list's <li> elements: a top and an `aria-posinset` (none for a gap marker).

const post = (no: number, top: number): ReadingItem => ({
  getBoundingClientRect: () => ({ top }),
  getAttribute: (name) => (name === 'aria-posinset' ? String(no) : null),
});
const gap = (top: number): ReadingItem => ({ getBoundingClientRect: () => ({ top }), getAttribute: () => null });

type Fake = { host: ReadingHost; items: readonly ReadingItem[]; height: number; fire: () => void; stops: () => number; listening: () => boolean };

const fakeHost = (items: readonly ReadingItem[], height: number, list: 'shown' | 'missing' = 'shown'): Fake => {
  let updates: readonly (() => void)[] = [];
  let stopped = 0;
  const fake: Fake = {
    items,
    height,
    host: {
      list: () => (list === 'missing' ? null : { children: fake.items }),
      viewportHeight: () => fake.height,
      watch: (update) => {
        updates = [...updates, update];
        return () => {
          stopped += 1;
          updates = updates.filter((one) => one !== update);
        };
      },
    },
    fire: () => {
      for (const update of updates) update();
    },
    stops: () => stopped,
    listening: () => updates.length > 0,
  };
  return fake;
};

describe('createReadingPosition', () => {
  it('reads 0 before anyone subscribes', () => {
    const fake = fakeHost([post(1, 0)], 800);
    expect(createReadingPosition(fake.host).getSnapshot()).toBe(0);
  });

  it('measures on subscribe: the last post whose top is above the bottom edge', () => {
    const fake = fakeHost([post(1, 0), post(2, 400), post(3, 799), post(4, 800)], 800);
    const position = createReadingPosition(fake.host);
    const onChange = vi.fn<() => void>();
    position.subscribe(onChange);
    expect(position.getSnapshot()).toBe(3);
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('a gap marker at the edge counts up to the post before it', () => {
    const fake = fakeHost([post(1, 0), post(2, 400), gap(780), post(98, 860)], 800);
    const position = createReadingPosition(fake.host);
    position.subscribe(() => undefined);
    expect(position.getSnapshot()).toBe(2);
  });

  it('a missing list reads 0 and tells no one', () => {
    const fake = fakeHost([post(1, 0)], 800, 'missing');
    const position = createReadingPosition(fake.host);
    const onChange = vi.fn<() => void>();
    position.subscribe(onChange);
    expect(position.getSnapshot()).toBe(0);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('measures again on each update and tells subscribers only when the post changes', () => {
    const fake = fakeHost([post(1, 0), post(2, 400), post(3, 900)], 800);
    const position = createReadingPosition(fake.host);
    const onChange = vi.fn<() => void>();
    position.subscribe(onChange);
    expect(position.getSnapshot()).toBe(2);

    fake.fire();
    expect(onChange).toHaveBeenCalledOnce();

    fake.items = [post(1, -500), post(2, -100), post(3, 400)];
    fake.fire();
    expect(position.getSnapshot()).toBe(3);
    expect(onChange).toHaveBeenCalledTimes(2);
  });

  it('reads the viewport height on each update', () => {
    const fake = fakeHost([post(1, 0), post(2, 400), post(3, 900)], 800);
    const position = createReadingPosition(fake.host);
    position.subscribe(() => undefined);
    fake.height = 1000;
    fake.fire();
    expect(position.getSnapshot()).toBe(3);
  });

  it('stops watching once, however often it is unsubscribed', () => {
    const fake = fakeHost([post(1, 0)], 800);
    const unsubscribe = createReadingPosition(fake.host).subscribe(() => undefined);
    expect(fake.listening()).toBe(true);
    unsubscribe();
    unsubscribe();
    expect(fake.listening()).toBe(false);
    expect(fake.stops()).toBe(1);
  });
});
