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

  it.each([
    ['an iPhone tab', { support: () => 'needsInstall' as const }, 'ホーム画面に追加すると通知を受け取れます'],
    ['refused permission', { permission: () => 'denied' as const }, '通知はブラウザの設定で止められています'],
  ])('explains %s instead of a button', async (_name, overrides, text) => {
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

  it('turns into a plain "denied" note when the prompt is refused', async () => {
    await render(<NotifyToggle makeDeps={() => deps({ requestPermission: async () => 'denied' })} />);
    await userEvent.click(page.getByRole('button', { name: '通知を受け取る' }));
    await expect.element(page.getByText('通知はブラウザの設定で止められています')).toBeVisible();
  });
});
