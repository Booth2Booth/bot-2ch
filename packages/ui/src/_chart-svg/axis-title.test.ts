// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { axisTitle, drawnAxisTitle } from './axis-title';

describe('axisTitle', () => {
  it('puts the unit in brackets after the label', () => {
    expect(axisTitle({ label: '気温', unit: '℃' })).toBe('気温 (℃)');
    expect(axisTitle({ label: '売上' })).toBe('売上');
  });
});

describe('drawnAxisTitle', () => {
  it('is the label and unit when the ticks are the values themselves', () => {
    expect(drawnAxisTitle({ label: '気温', unit: '℃' }, undefined)).toBe('気温 (℃)');
  });

  it('says what the ticks count from, and cuts the label rather than that', () => {
    expect(drawnAxisTitle({ label: '時刻', unit: 'ms' }, 1_766_493_000_000)).toBe('時刻 (ms)・1766493000000 からの差');
    expect(drawnAxisTitle({ label: 'あ'.repeat(40) }, 1_766_493_000_000)).toMatch(/^あ+…・1766493000000 からの差$/);
  });
});
