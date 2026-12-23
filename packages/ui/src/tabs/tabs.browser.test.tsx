import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent } from 'vitest/browser';
import { Tab, TabList, TabPanel, Tabs } from './index';
import { tokenColor } from '../_test/token-color';
import '../_test/styles.css';

const renderTabs = (labels: readonly string[]) =>
  render(
    <Tabs>
      <TabList aria-label="期間">
        {labels.map((label) => (
          <Tab key={label} id={label}>
            {label}
          </Tab>
        ))}
      </TabList>
      {labels.map((label) => (
        <TabPanel key={label} id={label}>
          {label}の中身
        </TabPanel>
      ))}
    </Tabs>,
  );
const tab = (name: string) => page.getByRole('tab', { name, exact: true });

describe('Tabs', () => {
  it('opens the first tab and switches on a click', async () => {
    await renderTabs(['今日', '今週']);
    await expect.element(page.getByText('今日の中身')).toBeVisible();
    await tab('今週').click();
    await expect.element(page.getByRole('tabpanel', { name: '今週' })).toHaveTextContent('今週の中身');
    expect(page.getByText('今日の中身').query()).toBeNull();
  });

  it('switches with the arrow keys and draws the ring inside the list', async () => {
    await renderTabs(['今日', '今週']);
    await userEvent.keyboard('{Tab}{ArrowRight}');
    await expect.element(tab('今週')).toHaveAttribute('aria-selected', 'true');
    expect(getComputedStyle(tab('今週').element()).outlineOffset).toBe('-2px');
  });

  it('marks the selected tab with an underline and weight, not colour alone', async () => {
    await renderTabs(['今日', '今週']);
    const [selected, other] = [getComputedStyle(tab('今日').element()), getComputedStyle(tab('今週').element())];
    expect(selected.borderBottomColor).toBe(tokenColor('--colors-accent-base'));
    expect(Number(selected.fontWeight)).toBeGreaterThan(Number(other.fontWeight));
  });

  it('scrolls many tabs inside the list on a phone', async () => {
    await page.viewport(375, 800);
    await renderTabs(Array.from({ length: 8 }, (_, i) => `とても長い見出し${i}`));
    const list = page.getByRole('tablist').element();
    expect(list.scrollWidth).toBeGreaterThan(list.clientWidth);
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(375);
    await page.viewport(1280, 800);
  });

  it('is 44px high under a finger and 32px under a mouse', async () => {
    await renderTabs(['今日', '今週']);
    const height = (): number => tab('今日').element().getBoundingClientRect().height;
    expect(height()).toBe(32);
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: true });
    await expect.poll(() => [matchMedia('(pointer: coarse)').matches, height()]).toEqual([true, 44]);
    await cdp().send('Emulation.setTouchEmulationEnabled', { enabled: false });
  });
});
