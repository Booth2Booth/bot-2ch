import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { TopicDialog } from './index';
import '../_test/styles.css';

const OPTIONS = [
  { id: '1', label: '1日' },
  { id: '3', label: '3日' },
  { id: '7', label: '7日' },
];
const LONG_ERROR = '議題は3件までです。どれかを終えてから出してください。';

type HostProps = {
  readonly form?: 'set' | 'end';
  readonly initiallyOpen?: boolean;
  /** A button on the page that opens the dialog, as the thread's menu does. */
  readonly hasOpener?: boolean;
  readonly isSubmitDisabled?: boolean;
  readonly isPending?: boolean;
  /** As the app does: once sent, the request stays out. */
  readonly pendsOnSubmit?: boolean;
  readonly errorMessage?: string;
  readonly onOpenChange?: (isOpen: boolean) => void;
  readonly onAskChange?: (ask: string) => void;
  readonly onDaysChange?: (id: string) => void;
  readonly onSubmit?: () => void;
};

/** The dialog is controlled; in the app an automaton holds this state. */
const Host = ({ form = 'set', initiallyOpen = true, pendsOnSubmit = false, hasOpener = false, ...props }: HostProps) => {
  const [isOpen, setOpen] = useState(initiallyOpen);
  const [ask, setAsk] = useState('');
  const [days, setDays] = useState('3');
  const [isSent, setSent] = useState(false);
  const frame = {
    isOpen,
    onOpenChange: (next: boolean) => {
      props.onOpenChange?.(next);
      setOpen(next);
    },
    cancelLabel: 'やめる',
    isPending: props.isPending === true || isSent,
    errorMessage: props.errorMessage,
    onSubmit: () => {
      props.onSubmit?.();
      if (pendsOnSubmit) setSent(true);
    },
  };
  const dialogOf =
    form === 'end' ? (
      <TopicDialog {...frame} kind="end" title="議題を終えますか？" description="スレはそのまま残ります。" submitLabel="議題を終える" />
    ) : (
      <TopicDialog
        {...frame}
        kind="set"
        title="議題にする"
        submitLabel="議題にする"
        askLabel="聞きたいこと"
        ask={ask}
        onAskChange={(next) => {
          props.onAskChange?.(next);
          setAsk(next);
        }}
        askMaxLength={200}
        daysLabel="期間"
        dayOptions={OPTIONS}
        days={days}
        onDaysChange={(id) => {
          props.onDaysChange?.(id);
          setDays(id);
        }}
        isSubmitDisabled={props.isSubmitDisabled === true}
      />
    );
  return (
    <>
      {hasOpener ? (
        <button type="button" onClick={() => setOpen(true)}>
          開く
        </button>
      ) : null}
      {dialogOf}
    </>
  );
};

const dialog = () => page.getByRole('dialog', { name: '議題にする' });
const confirm = () => page.getByRole('alertdialog', { name: '議題を終えますか？' });
const askField = () => page.getByRole('textbox', { name: '聞きたいこと' });
const group = () => page.getByRole('radiogroup', { name: '期間' });
const radio = (name: string) => page.getByRole('radio', { name });
const submit = () => page.getByRole('button', { name: '議題にする', exact: true });
const finish = () => page.getByRole('button', { name: '議題を終える' });
const cancel = () => page.getByRole('button', { name: 'やめる' });

const opener = () => page.getByRole('button', { name: '開く' });

/** A click on the dimmed page, outside the dialog. */
const clickOverlay = async (inside: Element) => {
  const overlay = inside.parentElement?.parentElement;
  if (!(overlay instanceof HTMLElement)) throw new Error('no ModalOverlay around the dialog');
  await userEvent.click(overlay, { position: { x: 4, y: 4 } });
};

const hasFocus = async (element: Element) => {
  await expect.poll(() => document.activeElement === element).toBe(true);
};

describe('TopicDialog, the set form', () => {
  it('is a dialog named by its title, with the focus in the ask field', async () => {
    await render(<Host />);

    await expect.element(dialog()).toBeVisible();
    await hasFocus(askField().element());
    await expect.element(askField()).toHaveAttribute('aria-required', 'true');
  });

  it('renders nothing while it is closed', async () => {
    await render(<Host initiallyOpen={false} />);

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  });

  it('reports the ask and takes no more than askMaxLength', async () => {
    const onAskChange = vi.fn<(ask: string) => void>();
    await render(<Host onAskChange={onAskChange} />);

    await askField().fill('a'.repeat(199));
    await userEvent.type(askField().element(), 'bcd');

    await expect.element(askField()).toHaveValue(`${'a'.repeat(199)}b`);
    await expect.element(askField()).toHaveAttribute('maxlength', '200');
    expect(onAskChange).toHaveBeenLastCalledWith(`${'a'.repeat(199)}b`);
  });

  it('has one group of radios named 期間, with the given one chosen', async () => {
    await render(<Host />);

    await expect.element(group()).toBeVisible();
    expect(
      group()
        .getByRole('radio')
        .elements()
        .map((one) => one.closest('label')?.textContent),
    ).toEqual(['1日', '3日', '7日']);
    await expect.element(radio('3日')).toBeChecked();
  });

  it('moves the choice with the arrow keys', async () => {
    const onDaysChange = vi.fn<(id: string) => void>();
    await render(<Host onDaysChange={onDaysChange} />);
    await expect.element(radio('3日')).toBeVisible();
    const chosen = radio('3日').element();
    if (chosen instanceof HTMLElement) chosen.focus();

    await userEvent.keyboard('{ArrowRight}');
    await expect.element(radio('7日')).toBeChecked();
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}');

    await expect.element(radio('1日')).toBeChecked();
    expect(onDaysChange.mock.calls).toEqual([['7'], ['3'], ['1']]);
  });

  it('reports a choice by click', async () => {
    const onDaysChange = vi.fn<(id: string) => void>();
    await render(<Host onDaysChange={onDaysChange} />);

    await group().getByText('7日').click();

    expect(onDaysChange.mock.calls).toEqual([['7']]);
  });

  it('keeps the submit button disabled while the app says the input is not ready', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Host isSubmitDisabled onSubmit={onSubmit} />);

    await expect.element(submit()).toBeDisabled();
    dialog().element().querySelector('form')?.requestSubmit();

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits from the button, and Enter in the field only breaks the line', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Host onSubmit={onSubmit} />);

    await userEvent.type(askField().element(), 'a{Enter}b');

    await expect.element(askField()).toHaveValue('a\nb');
    expect(onSubmit).not.toHaveBeenCalled();

    await submit().click();

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('shows several lines of the ask', async () => {
    await render(<Host />);

    await expect.element(askField()).toHaveAttribute('rows', '6');
  });

  it.each([
    ['the cancel button', async () => cancel().click()],
    ['Escape', async () => userEvent.keyboard('{Escape}')],
    ['a click outside', async () => clickOverlay(dialog().element())],
  ])('closes from %s', async (_way, close) => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host onOpenChange={onOpenChange} />);
    await hasFocus(askField().element());

    await close();

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });

  it('announces the error as an alert inside the dialog, and has none without one', async () => {
    const screen = await render(<Host />);
    await expect.element(dialog()).toBeVisible();
    expect(page.getByRole('alert').query()).toBeNull();

    await screen.rerender(<Host errorMessage={LONG_ERROR} />);

    await expect.element(dialog().getByRole('alert')).toHaveTextContent(LONG_ERROR);
  });
});

describe('TopicDialog while it sends', () => {
  it('takes no edit, no choice and no second submit', async () => {
    const onSubmit = vi.fn<() => void>();
    const onAskChange = vi.fn<(ask: string) => void>();
    const onDaysChange = vi.fn<(id: string) => void>();
    await render(<Host isPending onSubmit={onSubmit} onAskChange={onAskChange} onDaysChange={onDaysChange} />);
    await expect.element(dialog()).toBeVisible();

    const field = askField().element();
    if (field instanceof HTMLElement) field.focus();
    await hasFocus(field);
    await userEvent.keyboard('abc');
    await group().getByText('7日').click({ force: true });
    const chosen = radio('3日').element();
    if (chosen instanceof HTMLElement) chosen.focus();
    await userEvent.keyboard('{ArrowRight}');
    await submit().click({ force: true });
    dialog().element().querySelector('form')?.requestSubmit();

    await expect.element(askField()).toHaveValue('');
    await expect.element(radio('3日')).toBeChecked();
    await expect.element(cancel()).toBeDisabled();
    expect([onSubmit, onAskChange, onDaysChange].map((spy) => spy.mock.calls.length)).toEqual([0, 0, 0]);
  });

  it('cannot be dismissed', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host isPending onOpenChange={onOpenChange} />);
    await expect.element(dialog()).toBeVisible();
    await expect.poll(() => dialog().element().contains(document.activeElement)).toBe(true);

    await userEvent.keyboard('{Escape}');
    await clickOverlay(dialog().element());

    await expect.element(dialog()).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('leaves the focus on the submit button that sent it', async () => {
    await render(<Host pendsOnSubmit />);
    const button = submit().element();
    if (button instanceof HTMLElement) button.focus();
    await hasFocus(button);

    await userEvent.keyboard('{Enter}');

    await expect.element(cancel()).toBeDisabled();
    expect(document.activeElement).toBe(button);
  });
});

describe('TopicDialog, the end form', () => {
  it('asks only for a confirmation, with no fields', async () => {
    await render(<Host form="end" />);

    await expect.element(confirm().getByText('スレはそのまま残ります。')).toBeVisible();
    await expect.element(confirm()).toHaveAccessibleDescription('スレはそのまま残ります。');
    expect([page.getByRole('textbox').query(), page.getByRole('radiogroup').query()]).toEqual([null, null]);
  });

  it('submits and cancels', async () => {
    const onSubmit = vi.fn<() => void>();
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host form="end" onSubmit={onSubmit} onOpenChange={onOpenChange} />);

    await finish().click();
    await cancel().click();

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });

  it.each([
    ['the cancel button', async () => cancel().click()],
    ['Escape', async () => userEvent.keyboard('{Escape}')],
  ])('gives the focus back to what opened it on closing from %s', async (_way, close) => {
    await render(<Host form="end" initiallyOpen={false} hasOpener />);
    await expect.element(opener()).toBeVisible();
    const button = opener().element();
    if (button instanceof HTMLElement) button.focus();
    await userEvent.keyboard('{Enter}');
    await expect.poll(() => confirm().element().contains(document.activeElement)).toBe(true);

    await close();

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
    await hasFocus(button);
  });

  it('takes no second submit while it sends', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Host form="end" pendsOnSubmit onSubmit={onSubmit} />);

    await finish().click();
    await finish().click({ force: true });

    await expect.element(cancel()).toBeDisabled();
    expect(onSubmit).toHaveBeenCalledOnce();
  });
});

/** `region` asks every page for landmarks, which a lone component under test does not have. */
const violations = async (): Promise<readonly string[]> => {
  const result = await axe.run({ include: [document.body], exclude: ['[data-live-announcer]'] }, { rules: { region: { enabled: false } } });
  return result.violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(' ')}`);
};

describe('TopicDialog accessibility (axe)', () => {
  it.each([
    ['the set form', <Host key="set" />],
    ['the set form with an error', <Host key="error" errorMessage={LONG_ERROR} />],
    ['the set form while it sends', <Host key="pending" isPending />],
    ['the end form', <Host key="end" form="end" />],
  ])('finds nothing in %s', async (_name, host) => {
    await render(host);
    await expect.element(cancel()).toBeVisible();

    expect(await violations()).toEqual([]);
  });
});

describe('TopicDialog at 360 px', () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it('keeps every control inside the screen, with the longest error', async () => {
    await page.viewport(360, 640);
    await render(<Host errorMessage={LONG_ERROR} />);
    await expect.element(dialog()).toBeVisible();

    const root = dialog().element();
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
    for (const element of [askField(), radio('1日'), radio('7日'), cancel(), submit()].map((one) => one.element())) {
      const { left, right } = (element.closest('label') ?? element).getBoundingClientRect();
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(360);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  });

  it('keeps the end dialog inside the screen, with the longest error', async () => {
    await page.viewport(360, 640);
    await render(<Host form="end" errorMessage={LONG_ERROR} />);
    await expect.element(confirm()).toBeVisible();

    const root = confirm().element();
    expect(root.scrollWidth).toBeLessThanOrEqual(root.clientWidth);
    for (const element of [cancel(), finish()].map((one) => one.element())) {
      const { left, right, height } = element.getBoundingClientRect();
      expect(left).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(360);
      expect(height).toBeGreaterThanOrEqual(24);
    }
    expect(document.documentElement.scrollWidth).toBeLessThanOrEqual(360);
  });

  it('gives each period a box a finger can take, its label on one line', async () => {
    await page.viewport(360, 640);
    await render(<Host />);
    await expect.element(dialog()).toBeVisible();

    for (const name of ['1日', '3日', '7日']) {
      const box = radio(name).element().closest('label')?.getBoundingClientRect();
      expect(box?.height).toBeGreaterThanOrEqual(24);
      expect(box?.height).toBeLessThan(32);
      expect(box?.width).toBeGreaterThanOrEqual(24);
    }
  });
});
