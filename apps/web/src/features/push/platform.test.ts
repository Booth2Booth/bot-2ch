// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readPlatform } from './platform';

const noStandalone = () => ({ matches: false }) as MediaQueryList;

afterEach(() => {
  vi.restoreAllMocks();
});

describe('readPlatform', () => {
  it("hands this window's localStorage to the push adapter, which keeps the device's off intent there", () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: noStandalone });
    expect(readPlatform().storage).toBe(window.localStorage);
  });

  it('is no storage where reading localStorage throws (blocked site data)', () => {
    Object.defineProperty(window, 'matchMedia', { configurable: true, value: noStandalone });
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
      throw new DOMException('blocked', 'SecurityError');
    });
    expect(readPlatform().storage).toBeUndefined();
  });
});
