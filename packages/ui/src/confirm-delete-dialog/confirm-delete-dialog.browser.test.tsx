import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { ConfirmDeleteDialog } from './index';
import type { ConfirmDeleteDialogProps } from './index';
import '../_test/styles.css';

type HarnessProps = Partial<Pick<ConfirmDeleteDialogProps, 'isPending' | 'errorMessage' | 'isSubmitDisabled'>> & {
  readonly onSubmit?: () => void;
  readonly onOpenChange?: (isOpen: boolean) => void;
  readonly initiallyOpen?: boolean;
};

/** The dialog is controlled; the app's automaton holds this state. */
const Harness = ({ onSubmit = () => undefined, onOpenChange = () => undefined, initiallyOpen = false, isPending = false, errorMessage, isSubmitDisabled = false }: HarnessProps) => {
  const [isOpen, setOpen] = useState(initiallyOpen);
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState('');
  const change = (next: boolean) => {
    onOpenChange(next);
    if (!isPending) setOpen(next);
  };
  return (
    <ConfirmDeleteDialog
      triggerLabel="板を削除"
      title="板「ニュース」を削除"
      description="スレッドもすべて消えます。元に戻せません。"
      isOpen={isOpen}
      onOpenChange={change}
      reasonLabel="理由"
      reason={reason}
      onReasonChange={setReason}
      reasonMaxLength={500}
      confirmText="news"
      confirmLabel="確認のため板の ID「news」を入力"
      typed={typed}
      onTypedChange={setTyped}
      submitLabel="削除する"
      cancelLabel="やめる"
      isSubmitDisabled={isSubmitDisabled}
      isPending={isPending}
      errorMessage={errorMessage}
      onSubmit={onSubmit}
    />
  );
};

// An irreversible confirmation: react-aria's docs recommend alertdialog for it.
const dialog = () => page.getByRole('alertdialog', { name: '板「ニュース」を削除' });
const submit = () => page.getByRole('button', { name: '削除する' });
const trigger = () => page.getByRole('button', { name: '板を削除' });
const inDialog = () => dialog().element().contains(document.activeElement);

describe('ConfirmDeleteDialog', () => {
  it('opens a modal dialog named by its title from the trigger, with labelled fields', async () => {
    await render(<Harness />);
    await trigger().click();

    await expect.element(dialog()).toBeVisible();
    await expect.element(page.getByRole('textbox', { name: '理由' })).toBeVisible();
    await expect.element(page.getByRole('textbox', { name: '確認のため板の ID「news」を入力' })).toBeVisible();
    await expect.element(page.getByText('元に戻せません。')).toBeVisible();
  });

  it('puts focus in the reason field when it opens', async () => {
    await render(<Harness />);
    await trigger().click();

    await expect.poll(() => document.activeElement).toBe(page.getByRole('textbox', { name: '理由' }).element());
  });

  it('keeps the delete button disabled until the slug typed matches exactly', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Harness initiallyOpen onSubmit={onSubmit} />);

    await page.getByRole('textbox', { name: '理由' }).fill('spam');
    await expect.element(submit()).toBeDisabled();
    await page.getByRole('textbox', { name: /確認のため/ }).fill('new');
    await expect.element(submit()).toBeDisabled();
    await page.getByRole('textbox', { name: /確認のため/ }).fill('News');
    await expect.element(submit()).toBeDisabled();
    await page.getByRole('textbox', { name: /確認のため/ }).fill('news');
    await expect.element(submit()).toBeEnabled();

    await submit().click();
    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('stays disabled while the app says the input is not ready (an empty reason)', async () => {
    await render(<Harness initiallyOpen isSubmitDisabled />);

    await page.getByRole('textbox', { name: /確認のため/ }).fill('news');

    await expect.element(submit()).toBeDisabled();
  });

  it('submits with Enter in the slug field once it matches', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Harness initiallyOpen onSubmit={onSubmit} />);

    await page.getByRole('textbox', { name: '理由' }).fill('spam');
    await page.getByRole('textbox', { name: /確認のため/ }).fill('news');
    await userEvent.keyboard('{Enter}');

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('does not submit with Enter before the slug matches', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Harness initiallyOpen onSubmit={onSubmit} />);

    await page.getByRole('textbox', { name: '理由' }).fill('spam');
    await page.getByRole('textbox', { name: /確認のため/ }).fill('ne');
    await userEvent.keyboard('{Enter}');

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps Tab inside the dialog', async () => {
    await render(<Harness />);
    await trigger().click();
    await expect.poll(inDialog).toBe(true);

    for (let i = 0; i < 6; i += 1) {
      await userEvent.tab();
      expect(inDialog()).toBe(true);
    }
  });

  it('closes on Escape and gives focus back to the trigger', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Harness onOpenChange={onOpenChange} />);
    await trigger().click();
    await expect.poll(inDialog).toBe(true);

    await userEvent.keyboard('{Escape}');

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    await expect.poll(() => document.activeElement).toBe(trigger().element());
  });

  it('closes from the cancel button', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Harness initiallyOpen onOpenChange={onOpenChange} />);

    await page.getByRole('button', { name: 'やめる' }).click();

    expect(onOpenChange).toHaveBeenLastCalledWith(false);
    await expect.element(dialog()).not.toBeInTheDocument();
  });

  it('cannot be dismissed or resubmitted while the request runs', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Harness initiallyOpen isPending onOpenChange={onOpenChange} />);
    await expect.poll(inDialog).toBe(true);

    await userEvent.keyboard('{Escape}');

    await expect.element(dialog()).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
    await expect.element(submit()).toBeDisabled();
    await expect.element(page.getByRole('button', { name: 'やめる' })).toBeDisabled();
  });

  it('announces a failure as an alert inside the dialog', async () => {
    await render(<Harness initiallyOpen errorMessage="削除できませんでした。もう一度試してください。" />);

    await expect.element(page.getByRole('alert')).toHaveTextContent('削除できませんでした。もう一度試してください。');
  });
});

// A phone with the software keyboard up: only this much height is left above the keyboard.
const ABOVE_KEYBOARD_PX = 240;
const PHONE_WIDTH_PX = 390;
const PHONE_HEIGHT_PX = 844;

const confirmField = () => page.getByRole('textbox', { name: /確認のため/ });
const titleHeading = () => page.getByRole('heading', { name: '板「ニュース」を削除' });
const isAboveKeyboard = (element: Element): boolean => {
  const rect = element.getBoundingClientRect();
  return rect.top >= 0 && rect.bottom <= ABOVE_KEYBOARD_PX;
};
/** RAC's ModalOverlay wraps the Modal, which wraps the Dialog. */
const overlayOf = (dialogElement: Element): HTMLElement => {
  const overlay = dialogElement.parentElement?.parentElement;
  if (!(overlay instanceof HTMLElement)) throw new Error('no ModalOverlay around the dialog');
  return overlay;
};

describe('ConfirmDeleteDialog with the software keyboard up', () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  it('keeps the title and the confirm field reachable when the keyboard shrinks the viewport (Android)', async () => {
    await page.viewport(PHONE_WIDTH_PX, ABOVE_KEYBOARD_PX);
    await render(<Harness initiallyOpen />);
    await expect.element(dialog()).toBeVisible();

    await expect.poll(() => isAboveKeyboard(titleHeading().element())).toBe(true);
    confirmField().element().focus();
    await expect.poll(() => isAboveKeyboard(confirmField().element())).toBe(true);
    await confirmField().fill('news');
    await expect.element(submit()).not.toBeDisabled();
  });

  it('fits the dialog into the visual viewport left above the keyboard (iOS keeps the layout viewport tall)', async () => {
    await page.viewport(PHONE_WIDTH_PX, PHONE_HEIGHT_PX);
    await render(<Harness initiallyOpen />);
    await expect.element(dialog()).toBeVisible();

    overlayOf(dialog().element()).style.setProperty('--visual-viewport-height', `${ABOVE_KEYBOARD_PX}px`);

    await expect.poll(() => isAboveKeyboard(dialog().element())).toBe(true);
    confirmField().element().focus();
    await expect.poll(() => isAboveKeyboard(confirmField().element())).toBe(true);
  });
});
