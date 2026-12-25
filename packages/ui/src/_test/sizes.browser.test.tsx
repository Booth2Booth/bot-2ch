import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { cdp, page, userEvent } from 'vitest/browser';
import { Badge } from '../badge';
import { Button } from '../button';
import { Callout } from '../callout';
import { ConfirmDeleteDialog } from '../confirm-delete-dialog';
import { Dialog, DialogButton } from '../dialog';
import { Disclosure } from '../disclosure';
import { IconButton } from '../icon-button';
import { ImageGalleryProvider, ImageGalleryTrigger } from '../image-gallery';
import { MoveDialog } from '../move-dialog';
import { NumberField } from '../number-field';
import { SelectField } from '../select-field';
import { Tab, TabList, TabPanel, Tabs } from '../tabs';
import { TopicDialog } from '../topic-dialog';
import './styles.css';

// The drawn sizes are those of naporin0624/ui but for the dialogs (design doc §9), the same under a mouse and under a finger; only what a press reaches grows.

/** Turns the pointer into a finger, or back. */
const touch = async (enabled: boolean): Promise<void> => {
  await cdp().send('Emulation.setTouchEmulationEnabled', { enabled });
  await expect.poll(() => matchMedia('(pointer: coarse)').matches).toBe(enabled);
};

const FARTHEST = 30;

const isHit = (element: Element, x: number, y: number): boolean => {
  const hit = document.elementFromPoint(x, y);
  return hit !== null && element.contains(hit);
};

/** How far over (-1) or under (1) its box a press still reaches the element, in px. */
const pressReach = (element: Element, direction: 1 | -1): number => {
  const { left, width, top, bottom } = element.getBoundingClientRect();
  const from = direction === 1 ? bottom - 0.5 : top + 0.5;
  const missed = Array.from({ length: FARTHEST }, (_, index) => index + 1).find((px) => !isHit(element, left + width / 2, from + direction * px));
  return (missed ?? FARTHEST + 1) - 1;
};

const noop = vi.fn<() => void>();
const OPTIONS = [
  { id: 'a', label: '雑談' },
  { id: 'b', label: 'ニュース' },
];

const heightOf = (element: Element): number => element.getBoundingClientRect().height;
const fontOf = (element: Element): number => Number.parseFloat(getComputedStyle(element).fontSize);
const button = (name: string): Element => page.getByRole('button', { name, exact: true }).element();

/** `xs` of naporin0624/ui under a mouse, `sm` under a finger. */
const xs = (isFinger: boolean): number => (isFinger ? 0.8125 : 0.6875) * 15;

const deleteDialog = (
  <ConfirmDeleteDialog
    title="板を削除"
    description="元に戻せません。"
    isOpen
    onOpenChange={noop}
    reasonLabel="理由"
    reason=""
    onReasonChange={noop}
    reasonMaxLength={500}
    confirmation={{ text: 'news', label: '板の ID', typed: '', onTypedChange: noop }}
    submitLabel="削除する"
    cancelLabel="やめる"
    isSubmitDisabled
    isPending={false}
    onSubmit={noop}
  />
);

const moveDialog = (
  <MoveDialog
    title="スレを移動"
    currentLabel="今の板"
    current="雑談"
    isOpen
    onOpenChange={noop}
    destinationLabel="移動先"
    placeholder="板を選ぶ"
    options={OPTIONS}
    destination={undefined}
    onDestinationChange={noop}
    reasonLabel="理由"
    reason=""
    onReasonChange={noop}
    reasonMaxLength={500}
    requiredText="必須"
    submitLabel="移動する"
    cancelLabel="やめる"
    isSubmitDisabled
    isPending={false}
    onSubmit={noop}
  />
);

const topicDialog = (
  <TopicDialog
    kind="set"
    title="議題にする"
    isOpen
    onOpenChange={noop}
    askLabel="聞きたいこと"
    ask=""
    onAskChange={noop}
    askMaxLength={200}
    daysLabel="期間"
    dayOptions={['1', '3', '7'].map((id) => ({ id, label: `${id}日` }))}
    days="3"
    onDaysChange={noop}
    submitLabel="議題にする"
    cancelLabel="やめる"
    isSubmitDisabled
    isPending={false}
    onSubmit={noop}
  />
);

/** How many lines of text a text area shows without scrolling. */
const linesOf = (element: Element): number => {
  const { paddingTop, paddingBottom, lineHeight } = getComputedStyle(element);
  return Math.round((element.clientHeight - Number.parseFloat(paddingTop) - Number.parseFloat(paddingBottom)) / Number.parseFloat(lineHeight));
};

const IMAGE = { id: 'a', src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=', filename: 'a.png', originalHref: '/a', width: 100, height: 100 };

afterEach(async () => {
  await touch(false);
  await page.viewport(1280, 800);
});

it('draws rem sizes at a root of 15px', async () => {
  await render(<p>本文</p>);
  expect(fontOf(document.documentElement)).toBe(15);
});

describe.each([
  ['a mouse', false],
  ['a finger', true],
] as const)('under %s', (_pointer, isFinger) => {
  it('tabs are 24px high in the small size', async () => {
    await touch(isFinger);
    await render(
      <Tabs>
        <TabList aria-label="期間">
          <Tab id="a">今日</Tab>
        </TabList>
        <TabPanel id="a">中身</TabPanel>
      </Tabs>,
    );
    const tab = page.getByRole('tab').element();
    expect([heightOf(tab), fontOf(tab)]).toEqual([24, xs(isFinger)]);
  });

  it('a select, its options and a number are 24px high', async () => {
    await touch(isFinger);
    await render(
      <>
        <SelectField label="板" selectedKey="a" options={OPTIONS} modified={false} onReset={noop} onChange={noop} />
        <NumberField label="数" value={1} min={0} max={9} step={1} modified={false} onReset={noop} onChange={noop} />
      </>,
    );
    expect(heightOf(page.getByRole('spinbutton').element())).toBe(24);
    const trigger = page.getByRole('button', { name: /雑談/ });
    expect(heightOf(trigger.element())).toBe(24);
    await trigger.click();
    await expect.element(page.getByRole('option', { name: 'ニュース' })).toBeVisible();
    expect(page.getByRole('option').elements().map(heightOf)).toEqual([24, 24]);
  });

  it.each([
    ['delete', deleteDialog, ['やめる', '削除する']],
    ['move', moveDialog, ['やめる', '移動する']],
  ] as const)('the %s dialog is 448px wide, with controls 24px high', async (_name, dialog, names) => {
    await touch(isFinger);
    await render(dialog);
    const frame = document.querySelector('[role="dialog"], [role="alertdialog"]') ?? document.body;
    await expect.poll(() => frame.getBoundingClientRect().width).toBe(448);
    expect(names.map((name) => [heightOf(button(name)), fontOf(button(name))])).toEqual([
      [24, xs(isFinger)],
      [24, xs(isFinger)],
    ]);
    const lines = [...frame.querySelectorAll('input:not([type="hidden"]), button[aria-haspopup]')].filter((one) => one.closest('[aria-hidden="true"]') === null);
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.map(heightOf)).toEqual(lines.map(() => 24));
  });

  it('a plain dialog has the same buttons', async () => {
    await touch(isFinger);
    await render(
      <Dialog
        isOpen
        title="確認"
        onClose={noop}
        actions={
          <DialogButton variant="cancel" onPress={noop}>
            やめる
          </DialogButton>
        }
      >
        本文
      </Dialog>,
    );
    expect(heightOf(button('やめる'))).toBe(24);
  });

  it('a disclosure is 24px high, a callout icon 16px and a badge in the small size', async () => {
    await touch(isFinger);
    const { container } = await render(
      <>
        <Disclosure title="ログ" level={1}>
          中身
        </Disclosure>
        <Callout tone="info" toneLabel="情報">
          本文
        </Callout>
        <Badge>稼働中</Badge>
      </>,
    );
    expect(heightOf(button('ログ'))).toBe(24);
    expect(container.querySelector('[role="note"] svg')?.getBoundingClientRect().width).toBe(16);
    expect(fontOf(page.getByText('稼働中').element())).toBe((isFinger ? 0.8125 : 0.625) * 15);
  });

  it('the image viewer has outlined 28px icon buttons', async () => {
    await touch(isFinger);
    await render(
      <ImageGalleryProvider images={[IMAGE]}>
        <ImageGalleryTrigger imageID="a" aria-label="開く">
          画像
        </ImageGalleryTrigger>
      </ImageGalleryProvider>,
    );
    await userEvent.click(page.getByRole('button', { name: '開く' }));
    const buttons = page.getByRole('dialog').getByRole('button').elements();
    expect(buttons).toHaveLength(3);
    for (const one of buttons) {
      const [box, frame] = [one.getBoundingClientRect(), getComputedStyle(one, '::before')];
      expect([box.width, box.height]).toEqual(isFinger ? [44, 44] : [28, 28]);
      expect([frame.width, frame.height, frame.borderTopWidth, frame.boxSizing]).toEqual(['28px', '28px', '1px', 'border-box']);
      expect(one.querySelector('svg')).not.toBeNull();
    }
  });
});

describe.each([
  ['delete', deleteDialog],
  ['move', moveDialog],
  ['topic', topicDialog],
] as const)('the %s dialog', (_name, dialog) => {
  it('shows six lines of what is written', async () => {
    await render(dialog);
    expect(linesOf(page.getByRole('textbox').first().element())).toBe(6);
  });

  it('fills a phone but for the margins', async () => {
    await page.viewport(390, 844);
    await render(dialog);
    const frame = document.querySelector('[role="dialog"], [role="alertdialog"]') ?? document.body;
    await expect.poll(() => frame.getBoundingClientRect().width).toBe(360);
  });
});

const ABOVE_KEYBOARD_PX = 240;

/** The overlay's height, which RAC takes from the visual viewport. */
const setHeightLeft = (px: number): void => {
  const overlay = document.querySelector('[role="dialog"], [role="alertdialog"]')?.parentElement?.parentElement;
  overlay?.style.setProperty('--visual-viewport-height', `${px}px`);
};

describe.each([
  ['Android, which shrinks the page', ABOVE_KEYBOARD_PX],
  ['iOS, which keeps the page tall', 844],
] as const)('above the software keyboard of %s', (_system, pageHeight) => {
  it.each([
    ['delete', deleteDialog, '削除する'],
    ['move', moveDialog, '移動する'],
    ['topic', topicDialog, '議題にする'],
  ] as const)('the submit button of the %s dialog can be scrolled to, with nothing over it', async (_name, dialog, submitLabel) => {
    // Before the dialog opens: RAC measures again when the page is resized.
    await page.viewport(390, pageHeight);
    await render(dialog);
    setHeightLeft(ABOVE_KEYBOARD_PX);
    const frame = document.querySelector('[role="dialog"], [role="alertdialog"]') ?? document.body;
    await expect.poll(() => frame.getBoundingClientRect().bottom).toBeLessThanOrEqual(ABOVE_KEYBOARD_PX);

    await userEvent.wheel(page.getByRole('heading'), { delta: { y: 1000 } });

    await expect
      .poll(() => {
        const { left, top, width, height, bottom } = button(submitLabel).getBoundingClientRect();
        return bottom <= ABOVE_KEYBOARD_PX && isHit(button(submitLabel), left + width / 2, top + height / 2);
      })
      .toBe(true);
  });
});

it('a plain dialog leaves the margins of a phone free', async () => {
  await page.viewport(320, 568);
  await render(
    <Dialog isOpen title="確認" onClose={noop} actions={null}>
      本文
    </Dialog>,
  );
  const { left, right } = page.getByRole('dialog').element().getBoundingClientRect();
  expect([left, right]).toEqual([15, 305]);
});

it.each([
  ['delete', deleteDialog, ['理由', '板の ID']],
  ['move', moveDialog, ['移動先', '理由']],
  ['topic', topicDialog, ['聞きたいこと', '期間']],
] as const)('the %s dialog has each label over its control, which is as wide as the title', async (_name, dialog, labels) => {
  await page.viewport(390, 844);
  await render(dialog);
  const title = page.getByRole('heading').element().getBoundingClientRect();
  const placed = labels.map((text) => {
    const label = page.getByText(text, { exact: true }).element();
    const control = label.nextElementSibling?.getBoundingClientRect();
    return { isUnder: control !== undefined && label.getBoundingClientRect().bottom <= control.top, left: control?.left, width: control?.width };
  });
  expect(placed).toEqual(labels.map(() => ({ isUnder: true, left: title.left, width: title.width })));
});

it('the move dialog keeps the board the thread is on beside its label', async () => {
  await page.viewport(390, 844);
  await render(moveDialog);
  const [label, current] = ['今の板', '雑談'].map((text) => page.getByText(text, { exact: true }).first().element().getBoundingClientRect());
  expect(current?.left).toBeGreaterThan(label?.right ?? Infinity);
  expect(current?.top).toBe(label?.top);
});

it('the move dialog draws the focus ring on the trigger alone, not around the label too', async () => {
  await render(moveDialog);
  await userEvent.tab();
  await userEvent.tab({ shift: true });
  const trigger = document.activeElement ?? document.body;
  const field = trigger.closest('[data-focus-visible]:not(button)');
  expect(trigger.getAttribute('aria-haspopup')).toBe('listbox');
  expect(field?.hasAttribute('data-focus-visible')).toBe(true);
  expect([trigger, field ?? document.body].map((one) => getComputedStyle(one, '::after').content)).toEqual(['""', 'none']);
});

describe('what a finger reaches', () => {
  it('is shared between a period of the topic dialog and the submit button under it', async () => {
    await page.viewport(390, 844);
    await touch(true);
    await render(topicDialog);
    const period = page.getByText('7日', { exact: true }).element();
    // RAC hides the dialog for a moment, waiting for the software keyboard.
    await expect.poll(() => pressReach(period, -1), { timeout: 5000 }).toBeGreaterThan(0);
    expect(Math.min(pressReach(period, 1), pressReach(button('議題にする'), -1))).toBeGreaterThanOrEqual(3);
  });

  it('is not cut over the buttons of the topic dialog that has no periods', async () => {
    await page.viewport(390, 844);
    await touch(true);
    await render(
      <TopicDialog kind="end" title="議題を終える" description="いまの議題を終えます。" isOpen onOpenChange={noop} submitLabel="終える" cancelLabel="やめる" isPending={false} onSubmit={noop} />,
    );
    await expect.poll(() => pressReach(button('終える'), -1), { timeout: 5000 }).toBeGreaterThanOrEqual(6);
  });

  it('is the drawn box alone under a mouse, and more under a finger, for a button, a tab and a disclosure', async () => {
    await render(
      <div>
        <p>前の文</p>
        <Tabs>
          <TabList aria-label="期間">
            <Tab id="a">今日</Tab>
          </TabList>
          <TabPanel id="a">中身</TabPanel>
        </Tabs>
        <Disclosure title="ログ" level={1}>
          中身
        </Disclosure>
        <p>後の文</p>
        <Button>読む</Button>
      </div>,
    );
    const reached = () => [page.getByRole('tab').element(), button('ログ'), button('読む')].map((one) => pressReach(one, -1));
    // Half a pixel of rounding on either side.
    expect(Math.max(...reached())).toBeLessThanOrEqual(1);

    await touch(true);

    expect(Math.min(...reached())).toBeGreaterThanOrEqual(6);
  });
});

describe('a text field under a finger', () => {
  it('keeps its text at 16px, under which iOS zooms the page, inside the 24px box', async () => {
    await touch(true);
    await render(deleteDialog);
    const fields = [...document.querySelectorAll('[role="alertdialog"] :is(textarea, input)')];
    expect(fields.map(fontOf)).toEqual([16, 16]);
  });

  it('is in the small size of the design system under a mouse', async () => {
    await render(deleteDialog);
    const fields = [...document.querySelectorAll('[role="alertdialog"] :is(textarea, input)')];
    expect(fields.map(fontOf)).toEqual([xs(false), xs(false)]);
  });
});

it('keeps an icon button that has no frame as it was', async () => {
  await render(<IconButton aria-label="閉じる" size="lg" />);
  expect(getComputedStyle(button('閉じる'), '::before').content).toBe('none');
});
