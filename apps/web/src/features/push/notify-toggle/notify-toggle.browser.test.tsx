import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { ApiError } from '../../api/client';
import type { BrowserSubscription, PushDeps } from '../run';
import { NotifyToggle } from './index';

const subscription: BrowserSubscription = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/a',
  toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/a', keys: { p256dh: 'P', auth: 'A' } }),
  unsubscribe: async () => true,
};

const deps = (overrides: Partial<PushDeps> = {}): PushDeps => ({
  offIntent: { read: () => false, write: () => undefined },
  pendingDelete: { read: () => [], add: () => undefined, remove: () => undefined },
  support: () => 'ok',
  permission: () => 'default',
  requestPermission: async () => 'granted',
  current: async () => null,
  subscribe: async () => subscription,
  fetchKey: async () => 'PUB',
  register: async () => undefined,
  unregister: async () => undefined,
  ...overrides,
});

/** Off and on, the bell itself is the toggle: one press, no popover. */
const BELL = '通知を受け取る';

/** A bell with something to see (install steps, a failure, the browser's block) opens its notes in a popover. */
const openPanel = async (bellName: string) => {
  await userEvent.click(page.getByRole('button', { name: bellName, exact: true }));
  await expect.element(page.getByRole('dialog', { name: '通知' })).toBeVisible();
};

/** An open tooltip takes the first Escape; the pointer leaves the icons first so none opens on hover meanwhile. */
const closePanel = async () => {
  await userEvent.hover(page.getByRole('heading', { name: '通知' }));
  if (page.getByRole('tooltip').elements().length > 0) {
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('tooltip')).not.toBeInTheDocument();
    await expect.element(page.getByRole('dialog', { name: '通知' })).toBeVisible();
  }
  await userEvent.keyboard('{Escape}');
  await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
};

const touch = (type: string): PointerEvent =>
  new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerType: 'touch', pointerId: 2, isPrimary: true, button: 0, width: 10, height: 10 });

/** A finger on a phone: pointer events of the touch type and no hover, which alone would open a tooltip. */
const tap = (element: Element): void => {
  element.dispatchEvent(touch('pointerdown'));
  element.dispatchEvent(touch('pointerup'));
  element.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
};

/** Icons speak through their names; a tap shows the words in a tooltip (the same ones, unless given), for a phone with no hover. */
const expectHint = async (name: string, words: string = name) => {
  const hint = page.getByRole('button', { name, exact: true });
  await expect.element(hint).toBeVisible();
  tap(hint.element());
  await expect.element(page.getByRole('tooltip')).toHaveTextContent(words);
};

/** The failure is said once, by the status next to the bell: the warning icon is only named "要確認". */
const expectFailureSaidOnce = async (text: string) => {
  await expect.element(page.getByRole('status')).toHaveTextContent(text);
  expect(page.getByText(text).elements()).toHaveLength(1);
  await expectHint('要確認', text);
  expect(page.getByRole('button', { name: text }).elements()).toHaveLength(0);
};

describe('NotifyToggle', () => {
  it('registers again when the page is shown after an hour, with the bell on throughout', async () => {
    const register = vi.fn<PushDeps['register']>(async () => undefined);
    await render(<NotifyToggle makeDeps={() => deps({ current: async () => subscription, register })} />);
    const bell = page.getByRole('button', { name: BELL });
    await expect.element(bell).toHaveAttribute('aria-pressed', 'true');
    expect(register).toHaveBeenCalledTimes(1);

    let answer = (): void => undefined;
    register.mockReturnValueOnce(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 3_600_000);
    document.dispatchEvent(new Event('visibilitychange'));
    clock.mockRestore();

    await vi.waitFor(() => expect(register).toHaveBeenCalledTimes(2));
    await expect.element(bell).toHaveAttribute('aria-disabled', 'true');
    await expect.element(bell).toHaveAttribute('aria-pressed', 'true');
    answer();
    await expect.element(bell).not.toHaveAttribute('aria-disabled');
    await expect.element(bell).toHaveAttribute('aria-pressed', 'true');
  });

  it('turns notifications on and off with one press on the bell', async () => {
    let subscribed = false;
    await render(
      <NotifyToggle
        makeDeps={() =>
          deps({
            current: async () => (subscribed ? subscription : null),
            register: async () => {
              subscribed = true;
            },
            unregister: async () => {
              subscribed = false;
            },
          })
        }
      />,
    );

    const bell = page.getByRole('button', { name: BELL, exact: true });
    await expect.element(bell).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(bell);
    await expect.element(bell).toHaveAttribute('aria-pressed', 'true');
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
    await expect.element(bell).toHaveFocus();
    await userEvent.click(bell);
    await expect.element(bell).toHaveAttribute('aria-pressed', 'false');
    expect(page.getByRole('dialog').elements()).toHaveLength(0);
  });

  it('starts on when this browser is already subscribed', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ current: async () => subscription })} />);
    await expect.element(page.getByRole('button', { name: BELL, exact: true })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows nothing where Web Push is not available', async () => {
    const { container } = await render(<NotifyToggle makeDeps={() => deps({ support: () => 'unsupported' })} />);
    await vi.waitFor(() => expect(container.textContent).toBe(''));
    expect(container.querySelector('button')).toBeNull();
  });

  it('tells an iPhone reader, step by step, how to install the app to get notifications', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ support: () => 'needsInstall' })} />);
    await openPanel('通知: オフ（要確認）');
    const steps = page.getByRole('list', { name: 'ホーム画面に追加すると通知を受け取れます' });
    await expect.element(steps).toBeVisible();
    expect(
      steps
        .getByRole('listitem')
        .elements()
        .map((item) => item.querySelector('button')?.getAttribute('aria-label')),
    ).toEqual(['Safari の「共有」ボタンを押す', '「ホーム画面に追加」を選ぶ', 'ホーム画面に追加した bot-2ch を開き、このボタンを押す']);
    await expectHint('Safari の「共有」ボタンを押す');
    await expectHint('「ホーム画面に追加」を選ぶ');
    expect(page.getByRole('tooltip').elements()).toHaveLength(1);
    expect(page.getByRole('button', { name: '通知を受け取る' }).elements()).toHaveLength(0);
  });

  it('keeps focus on the button while it works, and ignores presses until it is done', async () => {
    let finish: () => void = () => undefined;
    const register = vi.fn<PushDeps['register']>(
      async () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    await render(<NotifyToggle makeDeps={() => deps({ register })} />);
    const button = page.getByRole('button', { name: BELL, exact: true });
    await userEvent.click(button);
    await expect.element(button).toHaveAttribute('aria-disabled', 'true');
    await expect.element(button).toHaveFocus();
    expect(button.element().closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
    await userEvent.keyboard('{Enter}');
    await vi.waitFor(() => expect(register).toHaveBeenCalledOnce());
    finish();
    await expect.element(button).toHaveAttribute('aria-pressed', 'true');
    await expect.element(button).not.toHaveAttribute('aria-disabled');
    await expect.element(button).toHaveFocus();
    expect(register).toHaveBeenCalledOnce();
  });

  it('shows a blocked bell, named for the browser setting, instead of the control when permission is refused', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ permission: () => 'denied' })} />);
    await openPanel('通知: ブロック中');
    await expectHint('通知はブラウザの設定で止められています');
    expect(page.getByRole('button', { name: '通知を受け取る' }).elements()).toHaveLength(0);
  });

  it('says why subscribing failed and lets the reader try again', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ register: async () => Promise.reject(new ApiError(409, 'PUSH_ENDPOINT_TAKEN')) })} />);
    await userEvent.click(page.getByRole('button', { name: BELL, exact: true }));
    await expect.element(page.getByRole('status')).toHaveTextContent('このブラウザは別のアカウントで登録されています');
    // The bell turns into the one with a dot and keeps the focus; its popover says why and offers the toggle again.
    await expect.element(page.getByRole('button', { name: '通知: オフ（要確認）', exact: true })).toHaveFocus();
    await openPanel('通知: オフ（要確認）');
    await expect.element(page.getByRole('button', { name: BELL })).toHaveAttribute('aria-pressed', 'false');
    await expectFailureSaidOnce('このブラウザは別のアカウントで登録されています');
    await closePanel();
    await expect.element(page.getByRole('button', { name: '通知: オフ（要確認）', exact: true })).toBeVisible();
  });

  it('says when this account already has too many browsers', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ register: async () => Promise.reject(new ApiError(409, 'PUSH_SUBSCRIPTION_LIMIT')) })} />);
    await userEvent.click(page.getByRole('button', { name: BELL, exact: true }));
    await expect.element(page.getByRole('status')).toHaveTextContent('このアカウントで通知を受け取れる端末は 10 台までです。使っていない端末で通知を止めてください');
  });

  it('says the browser kept its subscription after turning notifications off', async () => {
    const kept = { ...subscription, unsubscribe: async () => false };
    await render(<NotifyToggle makeDeps={() => deps({ current: async () => kept })} />);
    await userEvent.click(page.getByRole('button', { name: BELL, exact: true }));
    await expect.element(page.getByRole('status')).toHaveTextContent('この端末への通知は止めました（ブラウザに残った登録からは、通知は届きません）');
    await openPanel('通知: オフ（要確認）');
    await expect.element(page.getByRole('button', { name: BELL })).toHaveAttribute('aria-pressed', 'false');
  });

  it('says the server could not be checked, and that a press turns this device off', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ current: async () => subscription, register: async () => Promise.reject(new TypeError('network')) })} />);
    // Present on mount, so the status next to the bell says it before the popover is opened.
    await expect.element(page.getByRole('button', { name: '通知: オン（要確認）', exact: true })).toBeVisible();
    await expect.element(page.getByRole('status')).toHaveTextContent('サーバーの登録を確かめられませんでした。押すとこの端末の通知を止めます（再読み込みで確かめ直します）');
    await openPanel('通知: オン（要確認）');
    await expect.element(page.getByRole('button', { name: '通知を受け取る' })).toHaveAttribute('aria-pressed', 'true');
    await expectFailureSaidOnce('サーバーの登録を確かめられませんでした。押すとこの端末の通知を止めます（再読み込みで確かめ直します）');
  });

  it('turns into the blocked bell, keeping the focus, when the prompt is refused', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ requestPermission: async () => 'denied' })} />);
    await userEvent.click(page.getByRole('button', { name: BELL, exact: true }));
    await expect.element(page.getByRole('button', { name: '通知: ブロック中', exact: true })).toHaveFocus();
    await openPanel('通知: ブロック中');
    await expectHint('通知はブラウザの設定で止められています');
    await closePanel();
  });

  it('leaves the focus where it was when the bell first shows with something to see', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ support: () => 'needsInstall' })} />);
    await expect.element(page.getByRole('button', { name: '通知: オフ（要確認）', exact: true })).toBeVisible();
    expect(document.activeElement).toBe(document.body);
  });
});
