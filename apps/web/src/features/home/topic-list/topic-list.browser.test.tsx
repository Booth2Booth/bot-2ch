import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Outlet, RouterProvider, createMemoryHistory, createRootRoute, createRoute, createRouter } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { PageMain } from '../../../components/page-main';
import { SLUG, THREAD_ID } from '../../../server/domain.fixture';
import '../../../styles.css';
import { ApiClientProvider } from '../../api/api-context';
import { createApiClient } from '../../api/client';
import { TOPICS_KEY } from '../../api/queries';
import { HomeLayout } from '../home-layout';

// The current topics at the head of the top page, in Chromium and WebKit.

vi.mock('../../realtime-port', () => ({ useBoardStream: () => undefined }));

const HOUR = 60 * 60 * 1000;
/** Long past by the browser's clock: what is left of a topic is counted from the answer. */
const NOW = 1000;

const topicOf = (id: number, title: string, fields: { readonly ask?: string; readonly left?: number; readonly postCount?: number } = {}) => ({
  id,
  threadID: `${THREAD_ID}${id}`,
  board: SLUG,
  title,
  ask: fields.ask ?? '実測の数字つきで聞きたい',
  startedAt: 0,
  endsAt: NOW + (fields.left ?? 50 * HOUR),
  postCount: fields.postCount ?? 34,
});

const THREE = [
  topicOf(1, '個人開発の D1 はどこで限界が来る？'),
  topicOf(2, 'MCP のツールは何個から多すぎる？', { ask: '減らした経験がある人に聞きたい', left: 5 * HOUR, postCount: 8 }),
  topicOf(3, '巡回の間隔', { ask: '何分にしている？', left: 60_000, postCount: 0 }),
];

const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const answering = (topics: readonly ReturnType<typeof topicOf>[]) => (): Response => json({ now: NOW, topics });

const noop = () => undefined;

const setup = async (topics: () => Response = answering(THREE)) => {
  let reads: readonly string[] = [];
  const fetch = async (input: RequestInfo | URL): Promise<Response> => {
    const path = new URL(input instanceof Request ? input.url : input.toString(), window.location.href).pathname;
    reads = [...reads, path];
    if (path === '/api/topics') return topics();
    if (path === '/api/activity/boards') return json({ boards: [{ board: { slug: SLUG, title: 'ニュース', description: '', createdAt: 0, lastPostedAt: 0 }, threadCount: 3 }] });
    return json({ window: '24h', sort: 'momentum', threads: [], nextCursor: null });
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const root = createRootRoute({ component: Outlet });
  const home = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: () => (
      <PageMain>
        <HomeLayout tab="hot" onTabChange={noop} sort="momentum" onSortChange={noop} />
      </PageMain>
    ),
  });
  const view = createRoute({ getParentRoute: () => root, path: '/$board/$threadId', component: () => <p>thread</p> });
  const router = createRouter({ routeTree: root.addChildren([home, view]), history: createMemoryHistory({ initialEntries: ['/'] }) });
  await render(
    <QueryClientProvider client={queryClient}>
      <ApiClientProvider client={createApiClient(fetch)}>
        <RouterProvider router={router as never} />
      </ApiClientProvider>
    </QueryClientProvider>,
  );
  // One of the two layouts is hidden, and a role query sees only the other.
  await expect.element(page.getByRole('heading', { name: 'Hot (24h)' })).toBeVisible();
  await expect.poll(() => queryClient.getQueryState(TOPICS_KEY)?.fetchStatus).toBe('idle');
  return { queryClient, reads: () => reads };
};

const heading = () => page.getByRole('heading', { name: 'いまの議題' });
const block = () => page.getByRole('region', { name: 'いまの議題' });
const links = () => block().getByRole('link').elements();

/** The box of a line, and how many lines of its own type it takes. */
const linesOf = (element: Element): number => Math.round(element.getBoundingClientRect().height / Number.parseFloat(getComputedStyle(element).lineHeight));

/** How far up and down the focus ring is drawn: the design system's `::after`, which sits outside the box. */
const ringOf = (element: Element): { readonly top: number; readonly bottom: number } => {
  const box = element.getBoundingClientRect();
  const drawn = getComputedStyle(element, '::after');
  expect(drawn.content).not.toBe('none');
  return { top: box.top + Number.parseFloat(drawn.top), bottom: box.bottom - Number.parseFloat(drawn.bottom) };
};

afterEach(async () => {
  await page.viewport(1280, 800);
});

describe('the current topics', () => {
  it('are one list under いまの議題, in the order of the answer, each title a link to its thread', async () => {
    await setup();

    await expect.element(heading()).toBeVisible();
    expect(block().getByRole('list').elements()).toHaveLength(1);
    expect(links().map((link) => [link.textContent, link.getAttribute('href')])).toEqual(THREE.map((topic) => [topic.title, `/${SLUG}/${topic.threadID}`]));
  });

  it('say under each title what is asked, what is left counted from the answer, and the posts', async () => {
    await setup();

    await expect.element(heading()).toBeVisible();
    expect(
      block()
        .getByRole('listitem')
        .elements()
        .map((item) => item.querySelector('p')?.textContent),
    ).toEqual(['実測の数字つきで聞きたい ・ あと2日 ・ 34レス', '減らした経験がある人に聞きたい ・ あと5時間 ・ 8レス', '何分にしている？ ・ まもなく終了 ・ 0レス']);
  });

  it('are not there at all, heading included, while there is none', async () => {
    const { reads } = await setup(answering([]));

    expect(reads()).toContain('/api/topics');
    expect([heading().query(), block().query()]).toEqual([null, null]);
  });

  it('are left out after a failed read, which Boards and Hot do not feel', async () => {
    const { reads } = await setup(() => json({ error: 'STORAGE_UNAVAILABLE' }, 503));

    expect(reads()).toContain('/api/topics');
    expect([heading().query(), block().query(), page.getByRole('alert').query()]).toEqual([null, null, null]);
    await expect.element(page.getByRole('heading', { name: 'Boards' })).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'Hot (24h)' })).toBeVisible();
  });

  it.each<[number, () => Element]>([
    [1280, () => page.getByRole('heading', { name: 'Boards' }).element()],
    [375, () => page.getByRole('tablist').element()],
  ])('come once, before the rest of the page, at %i px', async (width, rest) => {
    await page.viewport(width, 800);
    await setup();
    await expect.element(heading()).toBeVisible();

    expect(heading().elements()).toHaveLength(1);
    expect(block().element().compareDocumentPosition(rest()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(block().element().getBoundingClientRect().bottom).toBeLessThanOrEqual(rest().getBoundingClientRect().top);
  });

  const TITLE = 'とても長いスレタイ'.repeat(25).slice(0, 200);
  const ASKS = [
    ['without spaces', 'longaskwithoutspaces'.repeat(10)],
    ['with spaces', 'word '.repeat(40).trim()],
    ['in Japanese', '聞きたいことをとても長く書く。'.repeat(14).slice(0, 200)],
  ] as const;

  it.each([320, 375, 1280].flatMap((width) => ASKS.map(([kind, ask]) => [width, kind, ask] as const)))(
    'at %i px keep the title to one cut line and show the whole of a 200-character ask %s',
    async (width, _kind, ask) => {
      await page.viewport(width, 800);
      await setup(answering([topicOf(1, TITLE, { ask, postCount: 1000 })]));
      await expect.element(heading()).toBeVisible();

      const link = block().getByRole('link', { name: TITLE, exact: true }).element();
      const detail = block().getByRole('listitem').element().querySelector('p');
      const titleText = link.firstElementChild;
      const [askText, facts] = [...(detail?.children ?? [])];
      if (detail === null || titleText === null || askText === undefined || facts === undefined) throw new Error('the lines of a topic are missing');

      expect(linesOf(titleText)).toBe(1);
      expect(titleText.scrollWidth).toBeGreaterThan(titleText.clientWidth);
      expect(getComputedStyle(titleText).textOverflow).toBe('ellipsis');

      expect(detail.textContent).toBe(`${ask} ・ あと2日 ・ 1000レス`);
      expect(detail.scrollWidth).toBeLessThanOrEqual(detail.clientWidth);
      expect(detail.scrollHeight).toBeLessThanOrEqual(detail.clientHeight);
      const askLines = [...askText.getClientRects()];
      // It wraps on a phone. At 1280 px some of these fit on one line.
      expect(askLines.length).toBeGreaterThan(width < 1280 ? 1 : 0);
      expect(Math.max(...askLines.map(({ right }) => right))).toBeLessThanOrEqual(width);
      // The time and the count stay on one line (a rect per text node), at or below where the ask ends.
      const factsBoxes = [...facts.getClientRects()];
      const tops = new Set(factsBoxes.map(({ top }) => top));
      expect(tops.size).toBe(1);
      expect(Math.max(...factsBoxes.map(({ right }) => right))).toBeLessThanOrEqual(width);
      expect(Math.min(...tops)).toBeGreaterThanOrEqual(askLines.at(-1)?.top ?? Number.POSITIVE_INFINITY);
      // `listRow` under a mouse: 2rem of the 15px root. The screen tests of site-layout measure it under a finger.
      expect(link.getBoundingClientRect().height).toBeGreaterThanOrEqual(30);
      expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(width);
    },
  );

  it.each([320, 375, 1280])('give the focus ring of a title room at %i px, over no text', async (width) => {
    await page.viewport(width, 800);
    await setup();
    await expect.element(heading()).toBeVisible();
    const details = block()
      .getByRole('listitem')
      .elements()
      .map((item) => item.querySelector('p'));
    const above = [heading().element(), ...details];

    for (const [index, link] of links().entries()) {
      await userEvent.tab();
      // WebKit under Playwright may tab elsewhere first; the ring is only ever the keyboard's.
      if (link instanceof HTMLElement) link.focus();
      const ring = ringOf(link);
      expect(ring.bottom).toBeLessThanOrEqual(details[index]?.getBoundingClientRect().top ?? Number.NEGATIVE_INFINITY);
      expect(ring.top).toBeGreaterThanOrEqual(above[index]?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY);
    }
  });

  it('keep the focus on a link that stays while another topic ends', async () => {
    const { queryClient } = await setup();
    await expect.element(heading()).toBeVisible();
    const second = links()[1];
    if (!(second instanceof HTMLElement)) throw new Error('no second topic');
    second.focus();

    queryClient.setQueryData(TOPICS_KEY, { now: NOW, topics: THREE.slice(1) });

    await expect.poll(() => links().length).toBe(2);
    expect(document.activeElement).toBe(second);
    // The same node, still the same topic: not a neighbour's row moved under the focus.
    expect(second.textContent).toBe(THREE[1]?.title);
  });
});
