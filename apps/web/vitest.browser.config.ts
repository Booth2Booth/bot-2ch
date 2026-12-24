import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineBrowserCommand, playwright } from '@vitest/browser-playwright';
import { defineConfig } from 'vitest/config';

// Real-browser tests of the views (`*.browser.test.tsx`): layout, scrolling and focus that jsdom cannot measure.
// The tests import src/styles.css, so postcss (Panda) applies the real stylesheet.
/** `*.touch.browser.test.tsx` run with a finger for a pointer (`pointer: coarse`, no hover), which WebKit takes only as a context option. */
const TOUCH_TESTS = 'src/**/*.touch.browser.test.tsx';
const finger = () => playwright({ contextOptions: { hasTouch: true } });

/** A real tap at a point of the element; vitest's userEvent has only the mouse. */
const tap = defineBrowserCommand<[selector: string, position: { readonly x: number; readonly y: number }]>(async ({ iframe }, selector, position) => iframe.locator(selector).tap({ position }));

// What the post highlighter loads, read from its source. Found late in a cache built without them, they reload the
// page mid-test; listing them also has such a cache rebuilt. A glob would take in every grammar Shiki ships.
const SHIKI_SOURCE = readFileSync(new URL('./src/features/markdown/highlight/shiki.ts', import.meta.url), 'utf8');
const SHIKI_DEPS = Array.from(SHIKI_SOURCE.matchAll(/^import (?!type )[^']*'(@shikijs\/[^']+)';/gm), ([, id = '']) => id);

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    include: ['react-aria-components', 'vitest-browser-react', '@tanstack/react-query', 'react-markdown', 'react-dom/client', 'react-dom/server', ...SHIKI_DEPS],
  },
  test: {
    name: 'web-browser',
    include: ['src/**/*.browser.{test,spec}.{ts,tsx}'],
    globalSetup: ['./scripts/ensure-styled-system.ts'],
    passWithNoTests: true,
    browser: {
      enabled: true,
      provider: playwright(),
      locators: { exact: false },
      commands: { tap },
      instances: [
        { browser: 'chromium', exclude: [TOUCH_TESTS] },
        { browser: 'webkit', exclude: [TOUCH_TESTS] },
        { browser: 'chromium', name: 'chromium-touch', include: [TOUCH_TESTS], provider: finger() },
        { browser: 'webkit', name: 'webkit-touch', include: [TOUCH_TESTS], provider: finger() },
      ],
      headless: true,
      screenshotFailures: false,
      viewport: { width: 1280, height: 800 },
    },
  },
});
