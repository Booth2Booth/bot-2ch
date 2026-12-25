// Saves masked files from a real browser, as a person does: what tells the server so is sent by the browser alone.
import { readFile } from 'node:fs/promises';
import { type Page, chromium, webkit } from 'playwright';

const HYDRATE_MS = 20_000;

export type MaskedSmoke = {
  readonly base: string;
  readonly path: string;
  /** Each masked file: its URL's path, and what it holds. */
  readonly files: readonly { readonly href: string; readonly bytes: Buffer }[];
  readonly check: (ok: boolean, what: string) => void;
};

const savedBy = async (page: Page, href: string): Promise<Buffer> => {
  const saved = page.waitForEvent('download');
  await page.locator(`a[href="${href}?download"]`).click();
  return readFile(await (await saved).path());
};

const saveAll = async (page: Page, { files }: MaskedSmoke): Promise<boolean> => {
  for (const { href, bytes } of files) if (!(await savedBy(page, href)).equals(bytes)) return false;
  return true;
};

/** The whole thread page: the app's router takes a pressed link first. */
const checkInChromium = async (smoke: MaskedSmoke): Promise<void> => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`${smoke.base}${smoke.path}`);
    await page.waitForFunction(() => Object.keys(document.querySelector('a[href$="?download"]') ?? {}).some((key) => key.startsWith('__reactFiber$')), undefined, { timeout: HYDRATE_MS });
    smoke.check(await saveAll(page, smoke), 'Chromium saves the masked files from the thread page');
  } finally {
    await browser.close();
  }
};

/** The links on a bare page of the same origin: headless WebKit hangs on the whole thread page. */
const checkInWebKit = async (smoke: MaskedSmoke): Promise<void> => {
  const browser = await webkit.launch();
  try {
    const page = await browser.newPage();
    const url = `${smoke.base}/masked-links`;
    const links = smoke.files.map(({ href }) => `<p><a href="${href}?download">${href}</a></p>`).join('');
    await page.route(url, (route) => route.fulfill({ contentType: 'text/html', body: links }));
    await page.goto(url);
    smoke.check(await saveAll(page, smoke), 'WebKit saves the masked files');
  } finally {
    await browser.close();
  }
};

export const checkMaskedInBrowsers = async (smoke: MaskedSmoke): Promise<void> => {
  await checkInChromium(smoke);
  await checkInWebKit(smoke);
};
