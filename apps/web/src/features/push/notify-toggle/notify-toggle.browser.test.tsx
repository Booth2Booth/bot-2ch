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

describe('NotifyToggle', () => {
  it('turns notifications on and off for this browser', async () => {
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

    const off = page.getByRole('button', { name: '通知を受け取る' });
    await expect.element(off).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(off);
    const on = page.getByRole('button', { name: '通知を受け取る' });
    await expect.element(on).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(on);
    await expect.element(page.getByRole('button', { name: '通知を受け取る' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('starts on when this browser is already subscribed', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ current: async () => subscription })} />);
    await expect.element(page.getByRole('button', { name: '通知を受け取る' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows nothing where Web Push is not available', async () => {
    const { container } = await render(<NotifyToggle makeDeps={() => deps({ support: () => 'unsupported' })} />);
    await vi.waitFor(() => expect(container.textContent).toBe(''));
    expect(container.querySelector('button')).toBeNull();
  });

  it('tells an iPhone reader, step by step, how to install the app to get notifications', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ support: () => 'needsInstall' })} />);
    const disclosure = page.getByText('ホーム画面に追加すると通知を受け取れます');
    await expect.element(disclosure).toBeVisible();
    await userEvent.click(disclosure);
    await expect.element(page.getByRole('list')).toBeVisible();
    expect(
      page
        .getByRole('listitem')
        .elements()
        .map((item) => item.textContent),
    ).toEqual(['Safari の「共有」ボタンを押す', '「ホーム画面に追加」を選ぶ', 'ホーム画面に追加した bot-2ch を開き、このボタンを押す']);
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
    const button = page.getByRole('button', { name: '通知を受け取る' });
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

  it.each([['refused permission', { permission: () => 'denied' as const }, '通知はブラウザの設定で止められています']])('explains %s instead of a button', async (_name, overrides, text) => {
    await render(<NotifyToggle makeDeps={() => deps(overrides)} />);
    await expect.element(page.getByText(text)).toBeVisible();
    expect(page.getByRole('button').elements()).toHaveLength(0);
  });

  it('says why subscribing failed and lets the reader try again', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ register: async () => Promise.reject(new ApiError(409, 'PUSH_ENDPOINT_TAKEN')) })} />);
    await userEvent.click(page.getByRole('button', { name: '通知を受け取る' }));
    await expect.element(page.getByRole('status')).toHaveTextContent('このブラウザは別のアカウントで登録されています');
    await expect.element(page.getByRole('button', { name: '通知を受け取る' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('says when this account already has too many browsers', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ register: async () => Promise.reject(new ApiError(409, 'PUSH_SUBSCRIPTION_LIMIT')) })} />);
    await userEvent.click(page.getByRole('button', { name: '通知を受け取る' }));
    await expect.element(page.getByRole('status')).toHaveTextContent('このアカウントで通知を受け取れる端末は 10 台までです。使っていない端末で通知を止めてください');
  });

  it('says the browser kept its subscription after turning notifications off', async () => {
    const kept = { ...subscription, unsubscribe: async () => false };
    await render(<NotifyToggle makeDeps={() => deps({ current: async () => kept })} />);
    await userEvent.click(page.getByRole('button', { name: '通知を受け取る' }));
    await expect.element(page.getByRole('status')).toHaveTextContent('この端末への通知は止めました（ブラウザに残った登録からは、通知は届きません）');
    await expect.element(page.getByRole('button', { name: '通知を受け取る' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('says the server could not be checked, and that a press turns this device off', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ current: async () => subscription, register: async () => Promise.reject(new TypeError('network')) })} />);
    await expect.element(page.getByRole('status')).toHaveTextContent('サーバーの登録を確かめられませんでした。押すとこの端末の通知を止めます（再読み込みで確かめ直します）');
    await expect.element(page.getByRole('button', { name: '通知を受け取る' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('turns into a plain "denied" note when the prompt is refused', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ requestPermission: async () => 'denied' })} />);
    await userEvent.click(page.getByRole('button', { name: '通知を受け取る' }));
    await expect.element(page.getByText('通知はブラウザの設定で止められています')).toBeVisible();
  });
});
