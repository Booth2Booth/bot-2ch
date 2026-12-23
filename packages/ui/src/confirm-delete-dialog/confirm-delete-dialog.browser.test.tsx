import { useState } from 'react';
import { Button } from 'react-aria-components';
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
      trigger={<Button>板を削除</Button>}
      title="板「ニュース」を削除"
      description="スレッドもすべて消えます。元に戻せません。"
      isOpen={isOpen}
      onOpenChange={change}
      reasonLabel="理由"
      reason={reason}
      onReasonChange={setReason}
      reasonMaxLength={500}
      confirmation={{ text: 'news', label: '確認のため板の ID「news」を入力', typed, onTypedChange: setTyped }}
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

type LightHarnessProps = { readonly onSubmit?: () => void };

/** No trigger and nothing to type: opened by a control elsewhere on the page, with a reason alone. */
const LightHarness = ({ onSubmit = () => undefined }: LightHarnessProps) => {
  const [isOpen, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  return (
    <>
      <Button onPress={() => setOpen(true)}>レス 3 を削除</Button>
      <ConfirmDeleteDialog
        title="レス 3 を削除"
        description="元に戻せません。"
        isOpen={isOpen}
        onOpenChange={setOpen}
        reasonLabel="理由"
        reason={reason}
        onReasonChange={setReason}
        reasonMaxLength={500}
        submitLabel="削除する"
        cancelLabel="やめる"
        isSubmitDisabled={reason === ''}
        isPending={false}
        onSubmit={onSubmit}
      />
    </>
  );
};

/** Sends for as long as the test holds it, as the app does: pending, and not ready for another submit. */
const SendingHarness = () => {
  const [isPending, setPending] = useState(false);
  const start = () => setPending(true);
  return <Harness initiallyOpen isPending={isPending} isSubmitDisabled={isPending} onSubmit={start} />;
};

describe('ConfirmDeleteDialog while it sends', () => {
  it.each<[string, () => Element]>([
    ['the delete button', () => submit().element()],
    ['the slug field', () => page.getByRole('textbox', { name: /「news」/ }).element()],
  ])('leaves the focus on %s, so a failure finds the admin where they were', async (_name, pressed) => {
    await render(<SendingHarness />);
    await page.getByRole('textbox', { name: '理由' }).fill('spam');
    await page.getByRole('textbox', { name: /「news」/ }).fill('news');
    const control = pressed();
    if (control instanceof HTMLElement) control.focus();

    await userEvent.keyboard('{Enter}');

    await expect.element(page.getByRole('button', { name: 'やめる' })).toBeDisabled();
    expect(document.activeElement).toBe(control);
  });
});

describe('ConfirmDeleteDialog without a trigger or a typed confirmation', () => {
  const opener = () => page.getByRole('button', { name: 'レス 3 を削除' });

  it('asks for the reason alone and submits it', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<LightHarness onSubmit={onSubmit} />);
    await opener().click();

    await expect.element(page.getByRole('alertdialog', { name: 'レス 3 を削除' })).toBeVisible();
    expect(page.getByRole('textbox').elements()).toHaveLength(1);
    await expect.element(submit()).toBeDisabled();
    await page.getByRole('textbox', { name: '理由' }).fill('spam');
    await submit().click();

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('gives focus back to the control that opened it', async () => {
    await render(<LightHarness />);
    await opener().click();
    await expect.element(page.getByRole('alertdialog')).toBeVisible();

    await userEvent.keyboard('{Escape}');

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
    await expect.poll(() => document.activeElement).toBe(opener().element());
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
