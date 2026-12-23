import { describe, expect, it } from 'vitest';

import { badgeKind } from './badge';

describe('Badge', () => {
  it('names its tone in the summary, and leaves out a neutral one', () => {
    expect(badgeKind.summarize({ label: '停止', tone: 'danger' }, [])).toBe('Badge 停止 (danger)');
    expect(badgeKind.summarize({ label: '下書き', tone: 'neutral' }, [])).toBe('Badge 下書き');
    expect(badgeKind.summarize({ label: '下書き' }, [])).toBe('Badge 下書き');
  });

  it.each(['neutral', 'accent', 'ok', 'danger'])('takes the tone %s', (tone) => {
    expect(badgeKind.props.safeParse({ label: 'x'.repeat(40), tone }).success).toBe(true);
  });

  it.each([
    ['no label', {}],
    ['an empty label', { label: '' }],
    ['a label of 41 characters', { label: 'x'.repeat(41) }],
    ['an unknown tone', { label: 'a', tone: 'red' }],
  ])('refuses %s', (_name, value) => {
    expect(badgeKind.props.safeParse(value).success).toBe(false);
  });
});
