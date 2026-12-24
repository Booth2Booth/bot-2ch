/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
// Every ui kind in a real browser: the example of each kind in UI_KIND_BY_TYPE is posted to one thread, and its
// page is opened at a phone's and a desktop's width. A new kind needs no change here.
// Inside `page.evaluate` keep callbacks unnamed: tsx wraps a named function in `__name`, which the page does not have.
import { mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { type Browser, chromium, type Page } from 'playwright';
import { UI_LIMITS } from '../../packages/domain/src/ui-spec/ui-spec';
import { UI_KIND_BY_TYPE } from '../../packages/domain/src/ui-spec/ui-kinds';
import { overlappingTexts, type PlacedText } from './text-overlap';

const WIDTHS = [375, 1280] as const;
const VIEWPORT_HEIGHT = 900;
const FALLBACK_NOTICE = 'この図は表示できませんでした';
const SHOTS = fileURLToPath(new URL('../../apps/web/.cloudflare/smoke-shots/', import.meta.url));
const HYDRATE_MS = 20_000;
/** An effect or a chart that measures itself reports late, after its node is hydrated. */
const SETTLE_MS = 500;

export type UIKindsSmoke = {
  readonly base: string;
  readonly slug: string;
  readonly threadID: string;
  readonly callTool: (name: string, args: object) => Promise<unknown>;
  readonly check: (ok: boolean, what: string) => void;
};

/** What stands right after the line that names the kind; `undefined` when nothing does. */
type Drawn = { readonly tag: string; readonly role: string | null; readonly width: number; readonly height: number } | undefined;
type Drawing = { readonly name: string; readonly texts: readonly PlacedText[] };

const TYPES = Object.keys(UI_KIND_BY_TYPE);
const markerOf = (type: string): string => `ui-kind:${type}`;

const EXAMPLES = Object.entries(UI_KIND_BY_TYPE).map(([type, { example }]) => `${markerOf(type)}\n\n\`\`\`ui\n${JSON.stringify(example)}\n\`\`\``);

/** As many fences per post as the board takes: the smoke shares one write limit (30 posts a minute). */
const BODIES = EXAMPLES.flatMap((_, index) => (index % UI_LIMITS.fencesPerPost === 0 ? [EXAMPLES.slice(index, index + UI_LIMITS.fencesPerPost).join('\n\n')] : []));

const postExamples = async ({ threadID, callTool }: UIKindsSmoke): Promise<void> => {
  for (const body of BODIES) await callTool('post', { thread_id: threadID, author: '名無し', body });
};

/** React keeps its fiber on each node it has hydrated, and each fence hydrates on its own (its Suspense boundary). */
const awaitHydrated = async (page: Page): Promise<void> => {
  await page.waitForFunction(
    (markers) => {
      const nodes = [...document.querySelectorAll('article p')].filter((node) => markers.includes(node.textContent)).map((node) => node.nextElementSibling);
      return nodes.length === markers.length && nodes.every((node) => node !== null && Object.keys(node).some((key) => key.startsWith('__reactFiber$')));
    },
    TYPES.map(markerOf),
    { timeout: HYDRATE_MS },
  );
};

const readDrawn = (page: Page, type: string): Promise<Drawn> =>
  page.evaluate((marker) => {
    const node = [...document.querySelectorAll('article p')].find((line) => line.textContent === marker)?.nextElementSibling;
    if (node === null || node === undefined) return undefined;
    const { width, height } = node.getBoundingClientRect();
    return { tag: node.tagName, role: node.getAttribute('role'), width, height };
  }, markerOf(type));

/** The texts of each drawing on the page; the ones in a closed tab or disclosure have no size and are left out. */
const readDrawings = (page: Page): Promise<readonly Drawing[]> =>
  page.evaluate(() =>
    [...document.querySelectorAll<SVGSVGElement>('svg[role="img"]')].map((svg) => ({
      name: svg.getAttribute('aria-label') ?? '',
      texts: [...svg.querySelectorAll('text')].flatMap((node) => {
        const { x, y, width, height } = node.getBBox();
        const matrix = node.getScreenCTM();
        if (matrix === null || width === 0 || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return [];
        const corners = [new DOMPoint(x, y), new DOMPoint(x + width, y), new DOMPoint(x + width, y + height), new DOMPoint(x, y + height)];
        const shown = [...node.childNodes].filter((child) => child.nodeName !== 'title').map((child) => child.textContent);
        return [{ text: shown.join(''), corners: corners.map((corner) => corner.matrixTransform(matrix)).map((corner) => [corner.x, corner.y] as const) }];
      }),
    })),
  );

const isDrawn = (drawn: Drawn): boolean => drawn !== undefined && drawn.tag === 'DIV' && drawn.role !== 'note' && drawn.width > 0 && drawn.height > 0;

const findUndrawn = async (page: Page): Promise<readonly string[]> => {
  let undrawn: readonly string[] = [];
  for (const type of TYPES) {
    const drawn = await readDrawn(page, type);
    if (!isDrawn(drawn)) undrawn = [...undrawn, `${type} is not drawn: ${JSON.stringify(drawn)}`];
  }
  return undrawn;
};

const findOverlaps = async (page: Page): Promise<readonly string[]> => {
  const drawings = await readDrawings(page);
  if (drawings.every(({ texts }) => texts.length === 0)) return ['no drawing has a text to measure'];
  return drawings.flatMap(({ name, texts }) => overlappingTexts(texts).map(({ texts: [a, b], depth }) => `"${name}": the texts "${a}" and "${b}" overlap by ${depth.toFixed(1)}px`));
};

const findSidewaysScroll = async (page: Page): Promise<readonly string[]> => {
  const { content, viewport } = await page.evaluate(() => ({ content: document.documentElement.scrollWidth, viewport: document.documentElement.clientWidth }));
  return content > viewport ? [`the page scrolls sideways: ${content}px of content in ${viewport}px`] : [];
};

const findFallbacks = async (page: Page): Promise<readonly string[]> => {
  const count = await page.getByText(FALLBACK_NOTICE).count();
  return count === 0 ? [] : [`${count} fences fell back to "${FALLBACK_NOTICE}"`];
};

/** What the page reports while it loads and hydrates: React's production build reports a mismatch as an uncaught error. */
const listen = (page: Page): (() => readonly string[]) => {
  let heard: readonly string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error' || message.type() === 'warning') heard = [...heard, `console ${message.type()}: ${message.text()} (${message.location().url})`];
  });
  page.on('pageerror', (error) => {
    heard = [...heard, `page error: ${error.message}`];
  });
  return () => heard;
};

const settle = async (page: Page): Promise<readonly string[]> => {
  try {
    await awaitHydrated(page);
  } catch (error) {
    return [`not every fence hydrated: ${String(error)}`];
  }
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  await page.waitForTimeout(SETTLE_MS);
  return [];
};

/** Everything wrong at one width, found after the screenshot is taken so that a failure leaves one to look at. */
const inspect = async (browser: Browser, url: string, width: number): Promise<readonly string[]> => {
  const page = await browser.newPage({ viewport: { width, height: VIEWPORT_HEIGHT } });
  const heard = listen(page);
  await page.goto(url);
  const unsettled = await settle(page);
  await page.screenshot({ path: `${SHOTS}ui-kinds-${width}.png`, fullPage: true });
  const found = [...unsettled, ...(await findFallbacks(page)), ...(await findUndrawn(page)), ...(await findSidewaysScroll(page)), ...(await findOverlaps(page)), ...heard()];
  await page.close();
  return found.map((finding) => `${width}px: ${finding}`);
};

const inspectAll = async (url: string): Promise<readonly string[]> => {
  const browser = await chromium.launch();
  let found: readonly string[] = [];
  try {
    for (const width of WIDTHS) found = [...found, ...(await inspect(browser, url, width))];
  } finally {
    await browser.close();
  }
  return found;
};

/** `threadID` is a thread of its own: the page must hold nothing but the examples. */
export const checkUIKindsInBrowser = async (smoke: UIKindsSmoke): Promise<void> => {
  await rm(SHOTS, { recursive: true, force: true });
  await mkdir(SHOTS, { recursive: true });
  await postExamples(smoke);
  const found = await inspectAll(`${smoke.base}/${smoke.slug}/${smoke.threadID}`);
  smoke.check(
    found.length === 0,
    `Chromium draws the examples of all ${TYPES.length} ui kinds at ${WIDTHS.join(' and ')}px${found.map((finding) => `\n  - ${finding}`).join('')}\n  screenshots: ${SHOTS}`,
  );
};
