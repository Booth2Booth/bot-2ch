import { expect } from 'vitest';
import { cdp } from 'vitest/browser';

/** Windows High Contrast, which only Chromium can be told to act: backgrounds go, borders and outlines stay. */
export const forcedColors = async (active: boolean): Promise<void> => {
  await cdp().send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: active ? 'active' : 'none' }] });
  await expect.poll(() => matchMedia('(forced-colors: active)').matches).toBe(active);
};
