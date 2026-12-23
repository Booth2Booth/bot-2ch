import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import '../../../styles.css';
import { ApiError } from '../../api/client';
import { pushDeps as deps, subscription } from '../push-deps.fixture';
import type { PushDeps } from '../run';
import { NotifyPanel, notifyLabel, useNotify } from './index';

/** The panel at a button of the test's own; the site's menu opens it for real (site-menu.browser.test.tsx). */
const Harness = ({ makeDeps }: { readonly makeDeps: () => PushDeps }) => {
  const notify = useNotify(makeDeps);
  const button = useRef<HTMLButtonElement>(null);
  const [isOpen, setOpen] = useState(false);
  return (
    <>
      <button ref={button} type="button" onClick={() => setOpen(true)}>
        {notifyLabel(notify.state)}
      </button>
      <NotifyPanel {...notify} triggerRef={button} isOpen={isOpen} onOpenChange={setOpen} />
    </>
  );
};

const TOGGLE = '通知を受け取る';

const toggle = () => page.getByRole('button', { name: TOGGLE, exact: true });

/** Opens the panel once the browser has answered `label`. */
const openPanel = async (label: string) => {
  const opener = page.getByRole('button', { name: label, exact: true });
  await expect.element(opener).toBeVisible();
  opener.element().focus();
  await userEvent.keyboard('{Enter}');
  await expect.element(page.getByRole('dialog')).toBeVisible();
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

const press = async (): Promise<void> => {
  await expect.element(toggle()).toBeVisible();
  toggle().element().focus();
  await userEvent.keyboard('{Enter}');
};

describe('NotifyPanel', () => {
  it('registers again when the page is shown after an hour, with notifications shown as on throughout', async () => {
    const register = vi.fn<PushDeps['register']>(async () => undefined);
    await render(<Harness makeDeps={() => deps({ current: async () => subscription, register })} />);
    await openPanel('通知: オン');
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'true');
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
    await expect.element(toggle()).toHaveAttribute('aria-disabled', 'true');
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'true');
    answer();
    await expect.element(toggle()).not.toHaveAttribute('aria-disabled');
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'true');
  });

  it('turns notifications on and off, and says which in words', async () => {
    let subscribed = false;
    const stateful = deps({
      current: async () => (subscribed ? subscription : null),
      register: async () => {
        subscribed = true;
      },
      unregister: async () => {
        subscribed = false;
      },
    });
    await render(<Harness makeDeps={() => stateful} />);
    await openPanel('通知: オフ');
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'false');

    await press();
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'true');
    await expect.element(page.getByRole('dialog', { name: '通知: オン' })).toBeVisible();
    await expect.element(toggle()).toHaveFocus();

    await press();
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'false');
    await expect.element(page.getByRole('dialog', { name: '通知: オフ' })).toBeVisible();
  });

  it('draws no ring around itself when it opens with the focus', async () => {
    await render(<Harness makeDeps={() => deps()} />);
    await openPanel('通知: オフ');
    const dialog = page.getByRole('dialog').element();
    await expect.poll(() => dialog.contains(document.activeElement)).toBe(true);
    expect(getComputedStyle(dialog, '::after').content).toBe('none');
  });

  it('asks for permission inside the press', async () => {
    const active = vi.fn<(isActive: boolean) => void>();
    const requestPermission: PushDeps['requestPermission'] = async () => {
      active(navigator.userActivation.isActive);
      return 'granted';
    };
    await render(<Harness makeDeps={() => deps({ requestPermission })} />);
    await openPanel('通知: オフ');
    await press();
    await vi.waitFor(() => expect(active).toHaveBeenCalledExactlyOnceWith(true));
  });

  it('starts on when this browser is already subscribed', async () => {
    await render(<Harness makeDeps={() => deps({ current: async () => subscription })} />);
    await openPanel('通知: オン');
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'true');
  });

  it('tells an iPhone reader, step by step, how to install the app to get notifications', async () => {
    await render(<Harness makeDeps={() => deps({ support: () => 'needsInstall' })} />);
    await openPanel('通知: オフ（要確認）');
    const steps = page.getByRole('list', { name: 'ホーム画面に追加すると通知を受け取れます' });
    await expect.element(steps).toBeVisible();
    expect(
      steps
        .getByRole('listitem')
        .elements()
        .map((item) => item.querySelector('button')?.getAttribute('aria-label')),
    ).toEqual(['Safari の「共有」ボタンを押す', '「ホーム画面に追加」を選ぶ', 'ホーム画面に追加した bot-2ch を開き、メニューの「通知」を押す']);
    await expectHint('Safari の「共有」ボタンを押す');
    await expectHint('「ホーム画面に追加」を選ぶ');
    expect(page.getByRole('tooltip').elements()).toHaveLength(1);
    expect(toggle().elements()).toHaveLength(0);
  });

  it('keeps focus on the toggle while it works, and ignores presses until it is done', async () => {
    let finish: () => void = () => undefined;
    const register = vi.fn<PushDeps['register']>(async () => new Promise<void>((resolve) => (finish = resolve)));
    await render(<Harness makeDeps={() => deps({ register })} />);
    await openPanel('通知: オフ');
    await press();
    await expect.element(toggle()).toHaveAttribute('aria-disabled', 'true');
    await expect.element(toggle()).toHaveFocus();
    expect(toggle().element().closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
    await userEvent.keyboard('{Enter}');
    await vi.waitFor(() => expect(register).toHaveBeenCalledOnce());
    finish();
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'true');
    await expect.element(toggle()).not.toHaveAttribute('aria-disabled');
    await expect.element(toggle()).toHaveFocus();
    expect(register).toHaveBeenCalledOnce();
  });

  it('explains the block of the browser instead of offering the toggle', async () => {
    await render(<Harness makeDeps={() => deps({ permission: () => 'denied' })} />);
    await openPanel('通知: ブロック中');
    await expectHint('通知はブラウザの設定で止められています');
    expect(toggle().elements()).toHaveLength(0);
  });

  it('hands the focus to that explanation when the prompt is refused', async () => {
    await render(<Harness makeDeps={() => deps({ requestPermission: async () => 'denied' })} />);
    await openPanel('通知: オフ');
    await press();
    await expect.element(page.getByRole('button', { name: '通知はブラウザの設定で止められています' })).toHaveFocus();
    await expect.element(page.getByRole('dialog', { name: '通知: ブロック中' })).toBeVisible();
  });

  it.each([
    ['PUSH_ENDPOINT_TAKEN', 'このブラウザは別のアカウントで登録されています'],
    ['PUSH_SUBSCRIPTION_LIMIT', 'このアカウントで通知を受け取れる端末は 10 台までです。使っていない端末で通知を止めてください'],
  ])('says why subscribing failed with %s, in the open panel, and lets the reader try again', async (code, text) => {
    await render(<Harness makeDeps={() => deps({ register: async () => Promise.reject(new ApiError(409, code)) })} />);
    await openPanel('通知: オフ');
    await press();
    await expectFailureSaidOnce(text);
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'false');
  });

  it('says the browser kept its subscription after turning notifications off', async () => {
    const kept = { ...subscription, unsubscribe: async () => false };
    await render(<Harness makeDeps={() => deps({ current: async () => kept })} />);
    await openPanel('通知: オン');
    await press();
    await expect.element(page.getByRole('status')).toHaveTextContent('この端末への通知は止めました（ブラウザに残った登録からは、通知は届きません）');
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'false');
  });

  it('says the server could not be checked before the panel is opened, and that a press turns this device off', async () => {
    const text = 'サーバーの登録を確かめられませんでした。押すとこの端末の通知を止めます（再読み込みで確かめ直します）';
    await render(<Harness makeDeps={() => deps({ current: async () => subscription, register: async () => Promise.reject(new TypeError('network')) })} />);
    await expect.element(page.getByRole('status')).toHaveTextContent(text);
    expect(document.activeElement).toBe(document.body);
    await openPanel('通知: オン（要確認）');
    await expect.element(toggle()).toHaveAttribute('aria-pressed', 'true');
    await expectFailureSaidOnce(text);
  });
});
