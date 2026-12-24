import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-react';
import { page, userEvent } from 'vitest/browser';
import { MoveDialog } from './index';
import type { MoveDialogProps } from './index';
import '../_test/styles.css';

const TITLE = '「今日の晩ごはん」を別の板へ移動';
const PLACEHOLDER = '板を選んでください';
const OPTIONS = [
  { id: 'news', label: 'ニュース' },
  { id: 'tech', label: '技術' },
  { id: 'food', label: '料理' },
];

type HostProps = Partial<
  Pick<
    MoveDialogProps,
    'title' | 'options' | 'destination' | 'reasonMaxLength' | 'isSubmitDisabled' | 'isPending' | 'errorMessage' | 'onOpenChange' | 'onDestinationChange' | 'onReasonChange' | 'onSubmit'
  >
> & {
  readonly initiallyOpen?: boolean;
  /** As the app does: once sent, the request stays out and another submit is not ready. */
  readonly pendsOnSubmit?: boolean;
};

/** The dialog is controlled; in the app an automaton holds this state. */
const Host = ({ initiallyOpen = true, pendsOnSubmit = false, ...props }: HostProps) => {
  const [isOpen, setOpen] = useState(initiallyOpen);
  const [destination, setDestination] = useState(props.destination);
  const [reason, setReason] = useState('');
  const [isSent, setSent] = useState(false);
  const isPending = props.isPending === true || isSent;
  return (
    <MoveDialog
      title={props.title ?? TITLE}
      currentLabel="現在の板"
      current="雑談"
      isOpen={isOpen}
      onOpenChange={(next) => {
        props.onOpenChange?.(next);
        setOpen(next);
      }}
      destinationLabel="移動先"
      placeholder={PLACEHOLDER}
      options={props.options ?? OPTIONS}
      destination={destination}
      onDestinationChange={(id) => {
        props.onDestinationChange?.(id);
        setDestination(id);
      }}
      reasonLabel="移動の理由"
      reason={reason}
      onReasonChange={(next) => {
        props.onReasonChange?.(next);
        setReason(next);
      }}
      reasonMaxLength={props.reasonMaxLength ?? 500}
      submitLabel="移動する"
      cancelLabel="やめる"
      requiredText="必須"
      isSubmitDisabled={props.isSubmitDisabled === true || isSent}
      isPending={isPending}
      errorMessage={props.errorMessage}
      onSubmit={() => {
        props.onSubmit?.();
        if (pendsOnSubmit) setSent(true);
      }}
    />
  );
};

const dialog = () => page.getByRole('dialog', { name: TITLE });
const destinationControl = () => page.getByRole('button', { name: '移動先' });
const reasonField = () => page.getByRole('textbox', { name: '移動の理由' });
const submit = () => page.getByRole('button', { name: '移動する', exact: true });
const cancel = () => page.getByRole('button', { name: 'やめる' });
const list = () => page.getByRole('listbox');
const option = (name: string) => page.getByRole('option', { name, exact: true });

const hasFocus = async (element: Element) => {
  await expect.poll(() => document.activeElement === element).toBe(true);
};

const openList = async () => {
  await destinationControl().click();
  await expect.element(list()).toBeVisible();
};

/** RAC's ModalOverlay wraps the Modal, which wraps the Dialog. Its corner is outside the dialog. */
const clickOverlay = async () => {
  const overlay = dialog().element().parentElement?.parentElement;
  if (!(overlay instanceof HTMLElement)) throw new Error('no ModalOverlay around the dialog');
  await userEvent.click(overlay, { position: { x: 4, y: 4 } });
};

/** Whether a pointer at the element's centre reaches it, rather than something drawn over it. */
const isOnTop = (element: Element): boolean => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return element.contains(document.elementFromPoint(left + width / 2, top + height / 2));
};

describe('MoveDialog', () => {
  it('is a dialog named by its title', async () => {
    await render(<Host />);

    await expect.element(dialog()).toBeVisible();
  });

  it('shows the board the thread is on, with its label', async () => {
    await render(<Host />);

    await expect.element(dialog().getByText('現在の板')).toBeVisible();
    await expect.element(dialog().getByText('雑談')).toBeVisible();
  });

  it('renders nothing while it is closed', async () => {
    await render(<Host initiallyOpen={false} />);

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    await expect.element(page.getByText(TITLE)).not.toBeInTheDocument();
    await expect.element(page.getByText('雑談')).not.toBeInTheDocument();
  });

  it('puts the focus on the destination control when it opens', async () => {
    await render(<Host />);
    await expect.element(destinationControl()).toBeVisible();

    await hasFocus(destinationControl().element());
  });

  it('tells assistive technology that the destination and the reason are required, with no native bubble', async () => {
    await render(<Host />);
    await expect.element(dialog()).toBeVisible();

    await expect.element(reasonField()).toHaveAttribute('aria-required', 'true');
    await expect.element(destinationControl()).toHaveAccessibleDescription('必須');
    expect(dialog().element().querySelector('form')?.checkValidity()).toBe(true);
  });

  it('shows the placeholder while no destination is set', async () => {
    await render(<Host />);

    await expect.element(destinationControl()).toHaveTextContent(PLACEHOLDER);
  });

  it('shows the label of the destination that is set', async () => {
    await render(<Host destination="tech" />);

    await expect.element(destinationControl()).toHaveTextContent('技術');
    await expect.element(destinationControl()).not.toHaveTextContent(PLACEHOLDER);
  });
});

describe('MoveDialog destination list', () => {
  it('holds exactly the options given, in their order', async () => {
    await render(<Host />);
    await openList();

    expect(
      page
        .getByRole('option')
        .elements()
        .map((element) => element.textContent),
    ).toEqual(OPTIONS.map(({ label }) => label));
  });

  it('opens above the modal, with nothing covering an option', async () => {
    await render(<Host />);
    await openList();

    for (const { label } of OPTIONS) {
      await expect.element(option(label)).toBeVisible();
      await expect.poll(() => isOnTop(option(label).element())).toBe(true);
    }
  });

  it('is chosen by click, and reports the id', async () => {
    const onDestinationChange = vi.fn<(id: string) => void>();
    await render(<Host onDestinationChange={onDestinationChange} />);
    await openList();

    await option('技術').click();

    expect(onDestinationChange.mock.calls).toEqual([['tech']]);
    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(destinationControl()).toHaveTextContent('技術');
  });

  it('is chosen by keyboard, and reports the id', async () => {
    const onDestinationChange = vi.fn<(id: string) => void>();
    await render(<Host onDestinationChange={onDestinationChange} />);
    await expect.element(destinationControl()).toBeVisible();
    await hasFocus(destinationControl().element());

    await userEvent.keyboard('{Enter}');
    await hasFocus(option('ニュース').element());
    await userEvent.keyboard('{ArrowDown}{Enter}');

    expect(onDestinationChange.mock.calls).toEqual([['tech']]);
    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(destinationControl()).toHaveTextContent('技術');
    await hasFocus(destinationControl().element());
  });
});

describe('MoveDialog selected option', () => {
  const colourOf = (element: Element): string => getComputedStyle(element).color;
  const markOf = (element: Element): string => getComputedStyle(element, '::before').content;

  it('takes the primary text colour while it has the focus', async () => {
    await render(<Host destination="tech" />);
    await openList();
    await hasFocus(option('技術').element());

    expect(colourOf(option('技術').element())).toBe(colourOf(page.getByRole('heading').element()));
  });

  it('is told apart by a mark, not by colour alone, which stays out of its name', async () => {
    await render(<Host destination="tech" />);
    await openList();

    expect(markOf(option('技術').element())).toBe('""');
    expect(markOf(option('料理').element())).toBe('none');
    await expect.element(option('技術')).toHaveAccessibleName('技術');
  });
});

describe('MoveDialog dismissal', () => {
  it('closes only the open list on the first Escape', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host onOpenChange={onOpenChange} />);
    await openList();

    await userEvent.keyboard('{Escape}');

    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(dialog()).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('closes on the Escape after the one that closed the list', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host onOpenChange={onOpenChange} />);
    await openList();
    await userEvent.keyboard('{Escape}');
    await expect.element(list()).not.toBeInTheDocument();
    await hasFocus(destinationControl().element());

    await userEvent.keyboard('{Escape}');

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });

  it('closes from the cancel button', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host onOpenChange={onOpenChange} />);

    await cancel().click();

    expect(onOpenChange.mock.calls).toEqual([[false]]);
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
  });

  it('closes from a click on the overlay', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host onOpenChange={onOpenChange} />);
    await expect.element(dialog()).toBeVisible();

    await clickOverlay();

    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    expect(onOpenChange.mock.calls).toEqual([[false]]);
  });
});

describe('MoveDialog reason and submit', () => {
  it('reports the reason as it is typed', async () => {
    const onReasonChange = vi.fn<(reason: string) => void>();
    await render(<Host onReasonChange={onReasonChange} />);

    await reasonField().fill('板違いのため');

    expect(onReasonChange).toHaveBeenLastCalledWith('板違いのため');
    await expect.element(reasonField()).toHaveValue('板違いのため');
  });

  it('takes no more of a reason than reasonMaxLength', async () => {
    await render(<Host reasonMaxLength={5} />);

    await userEvent.type(reasonField().element(), 'abcdefgh');

    await expect.element(reasonField()).toHaveValue('abcde');
    await expect.element(reasonField()).toHaveAttribute('maxlength', '5');
  });

  it('keeps the submit button disabled while the app says the input is not ready', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Host isSubmitDisabled onSubmit={onSubmit} />);

    await expect.element(submit()).toBeDisabled();
    await submit().click({ force: true });

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('submits once from the submit button', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Host destination="tech" onSubmit={onSubmit} />);

    await submit().click();

    expect(onSubmit).toHaveBeenCalledOnce();
  });
});

describe('MoveDialog while it sends', () => {
  it('stays open on Escape', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host isPending onOpenChange={onOpenChange} />);
    await expect.element(dialog()).toBeVisible();
    await expect.poll(() => dialog().element().contains(document.activeElement)).toBe(true);

    await userEvent.keyboard('{Escape}');

    await expect.element(dialog()).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('stays open on a click on the overlay', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host isPending onOpenChange={onOpenChange} />);
    await expect.element(dialog()).toBeVisible();

    await clickOverlay();

    await expect.element(dialog()).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('stays open on the cancel button', async () => {
    const onOpenChange = vi.fn<(isOpen: boolean) => void>();
    await render(<Host isPending onOpenChange={onOpenChange} />);

    await cancel().click({ force: true });

    await expect.element(dialog()).toBeVisible();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it('does not let the destination be changed', async () => {
    const onDestinationChange = vi.fn<(id: string) => void>();
    await render(<Host isPending destination="tech" onDestinationChange={onDestinationChange} />);
    await expect.element(dialog()).toBeVisible();

    await destinationControl().click({ force: true });
    expect(list().elements()).toHaveLength(0);
    const control = destinationControl().element();
    if (control instanceof HTMLElement) control.focus();
    for (const key of ['{ArrowRight}', '{ArrowLeft}', '{Enter}', ' ', '{ArrowDown}']) {
      await userEvent.keyboard(key);
      expect(list().elements()).toHaveLength(0);
    }

    expect(onDestinationChange).not.toHaveBeenCalled();
    await expect.element(destinationControl()).toHaveTextContent('技術');
  });

  it('takes no choice from a list that was open when the request went out', async () => {
    const onDestinationChange = vi.fn<(id: string) => void>();
    const screen = await render(<Host destination="tech" onDestinationChange={onDestinationChange} />);
    await openList();

    await screen.rerender(<Host destination="tech" isPending onDestinationChange={onDestinationChange} />);
    await option('料理').click();

    await expect.element(list()).not.toBeInTheDocument();
    expect(onDestinationChange).not.toHaveBeenCalled();
  });

  it('does not let the reason be changed', async () => {
    const onReasonChange = vi.fn<(reason: string) => void>();
    await render(<Host isPending onReasonChange={onReasonChange} />);

    await reasonField().click({ force: true });
    const field = reasonField().element();
    if (field instanceof HTMLElement) field.focus();
    await userEvent.keyboard('abc');

    await expect.element(reasonField()).toHaveValue('');
    expect(onReasonChange).not.toHaveBeenCalled();
  });

  it('does not submit a second time', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Host destination="tech" pendsOnSubmit onSubmit={onSubmit} />);

    await submit().click();
    await submit().click({ force: true });
    await userEvent.keyboard('{Enter}');

    expect(onSubmit).toHaveBeenCalledOnce();
  });

  it('takes no submit on isPending alone', async () => {
    const onSubmit = vi.fn<() => void>();
    await render(<Host isPending destination="tech" onSubmit={onSubmit} />);
    await expect.element(dialog()).toBeVisible();

    await submit().click({ force: true });
    dialog().element().querySelector('form')?.requestSubmit();

    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('says that the destination control takes no press and the reason no edit', async () => {
    await render(<Host isPending destination="tech" />);

    await expect.element(destinationControl()).toHaveAttribute('aria-disabled', 'true');
    await expect.element(reasonField()).toHaveAttribute('readonly');
  });

  it.each(['{ArrowUp}', 'z'])('changes no destination on %s', async (key) => {
    const onDestinationChange = vi.fn<(id: string) => void>();
    const options = [...OPTIONS, { id: 'zoo', label: 'zoo' }];
    await render(<Host isPending options={options} destination="food" onDestinationChange={onDestinationChange} />);
    await expect.element(dialog()).toBeVisible();
    const control = destinationControl().element();
    if (control instanceof HTMLElement) control.focus();
    await hasFocus(control);

    await userEvent.keyboard(key);

    expect(list().elements()).toHaveLength(0);
    expect(onDestinationChange).not.toHaveBeenCalled();
  });

  it('leaves the focus on the submit button that sent it', async () => {
    await render(<Host destination="tech" pendsOnSubmit />);
    const button = submit().element();
    if (button instanceof HTMLElement) button.focus();
    await hasFocus(button);

    await userEvent.keyboard('{Enter}');

    await expect.element(cancel()).toBeDisabled();
    expect(document.activeElement).toBe(button);
  });

  it.each([
    ['the destination control', () => destinationControl().element()],
    ['the reason field', () => reasonField().element()],
  ])('leaves the focus on %s when the request goes out', async (_name, find) => {
    const screen = await render(<Host destination="tech" />);
    await expect.element(dialog()).toBeVisible();
    const control = find();
    if (control instanceof HTMLElement) control.focus();
    await hasFocus(control);

    await screen.rerender(<Host destination="tech" isPending />);

    await expect.element(cancel()).toBeDisabled();
    expect(document.activeElement).toBe(control);
  });
});

describe('MoveDialog failure', () => {
  it('announces the error message as an alert inside the dialog', async () => {
    await render(<Host errorMessage="移動できませんでした。もう一度試してください。" />);

    await expect.element(dialog().getByRole('alert')).toHaveTextContent('移動できませんでした。もう一度試してください。');
  });

  it('has no alert without an error message', async () => {
    await render(<Host />);
    await expect.element(dialog()).toBeVisible();

    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });
});

/** `region` asks every page for landmarks, which a lone component under test does not have. */
const violations = async (): Promise<readonly string[]> => {
  // react-aria's live announcer keeps nodes of its own, outside the component.
  const result = await axe.run({ include: [document.body], exclude: ['[data-live-announcer]'] }, { rules: { region: { enabled: false } } });
  return result.violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(' ')}`);
};

// The design system has a dark theme only, so there is no light one to audit.
describe('MoveDialog accessibility (axe)', () => {
  it('finds nothing with the list closed', async () => {
    await render(<Host destination="tech" />);
    await expect.element(dialog()).toBeVisible();

    expect(await violations()).toEqual([]);
  });

  it('finds nothing in the placeholder state', async () => {
    await render(<Host isSubmitDisabled />);
    await expect.element(dialog()).toBeVisible();

    expect(await violations()).toEqual([]);
  });

  it('finds nothing with the list open', async () => {
    await render(<Host />);
    await openList();

    expect(await violations()).toEqual([]);
  });

  it('finds nothing while it sends', async () => {
    await render(<Host isPending destination="tech" />);
    await expect.element(cancel()).toBeDisabled();

    expect(await violations()).toEqual([]);
  });

  it('finds nothing with an error', async () => {
    await render(<Host destination="tech" errorMessage="移動できませんでした。" />);
    await expect.element(page.getByRole('alert')).toBeVisible();

    expect(await violations()).toEqual([]);
  });
});

const NARROW_PX = 320;
const LONG_TITLE = `「${'とても長いスレッドのタイトル'.repeat(4)}${'unbroken'.repeat(10)}」を移動`;
const LONG_LABEL = `${'とても長い板の名前'.repeat(4)}${'unbroken'.repeat(10)}`;

const isWithinScreen = (element: Element): boolean => {
  const { left, right } = element.getBoundingClientRect();
  return left >= 0 && right <= NARROW_PX;
};
const fitsItsWidth = (element: Element): boolean => element.scrollWidth <= element.clientWidth;

describe('MoveDialog at 320 px', () => {
  afterEach(async () => {
    await page.viewport(1280, 800);
  });

  const renderNarrow = async () => {
    await page.viewport(NARROW_PX, 640);
    await render(<Host title={LONG_TITLE} options={[{ id: 'long', label: LONG_LABEL }]} destination="long" />);
    await expect.element(page.getByRole('dialog', { name: LONG_TITLE })).toBeVisible();
  };

  it('does not overflow horizontally with a long title and a long destination', async () => {
    await renderNarrow();
    const root = page.getByRole('dialog', { name: LONG_TITLE }).element();

    expect(fitsItsWidth(root)).toBe(true);
    for (const element of [root, destinationControl().element(), reasonField().element(), cancel().element(), submit().element()]) {
      expect(isWithinScreen(element)).toBe(true);
    }
    expect(fitsItsWidth(document.documentElement)).toBe(true);
  });

  it('does not overflow horizontally with the list open', async () => {
    await renderNarrow();
    await openList();

    await expect.poll(() => isWithinScreen(list().element())).toBe(true);
    expect(fitsItsWidth(list().element())).toBe(true);
    expect(isWithinScreen(option(LONG_LABEL).element())).toBe(true);
  });
});
