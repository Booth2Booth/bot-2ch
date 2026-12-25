import { memo, useCallback } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Dialog, DialogTrigger, Form, Heading, Input, Label, Modal, ModalOverlay, Text, TextArea, TextField } from 'react-aria-components';
import { Button } from '../button';
import * as frame from '../dialog/styles.css';
import { inputLabel, textArea, textInput } from '../field-row/styles.css';
import * as styles from './styles.css';

/** What the admin must type to confirm (a board's slug); the delete button stays disabled until it matches. */
export type TypedConfirmation = {
  readonly text: string;
  readonly label: string;
  readonly typed: string;
  readonly onTypedChange: (typed: string) => void;
};

export type ConfirmDeleteDialogProps = {
  /** The button that opens it (a react-aria Button). Without one, the app opens it from a control of its own. */
  readonly trigger?: ReactNode;
  readonly title: string;
  readonly description: ReactNode;
  /** Controlled: the app's automaton decides whether the dialog is open. */
  readonly isOpen: boolean;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly reasonLabel: string;
  readonly reason: string;
  readonly onReasonChange: (reason: string) => void;
  readonly reasonMaxLength: number;
  /** Asked only where the loss is large; without it the reason alone confirms. */
  readonly confirmation?: TypedConfirmation;
  readonly submitLabel: string;
  readonly cancelLabel: string;
  /** The app's own check (e.g. a reason within its bounds), on top of the typed confirmation. */
  readonly isSubmitDisabled: boolean;
  /** The request is out: nothing can be changed, submitted or dismissed. */
  readonly isPending: boolean;
  readonly errorMessage?: string;
  readonly onSubmit: () => void;
};

type FieldsProps = Omit<ConfirmDeleteDialogProps, 'trigger' | 'isOpen' | 'onOpenChange'> & { readonly onCancel: () => void };

const isConfirmed = (confirmation: TypedConfirmation | undefined): boolean => confirmation === undefined || confirmation.typed === confirmation.text;

const ConfirmationField = ({ text, label, typed, onTypedChange, isPending }: TypedConfirmation & { readonly isPending: boolean }) => (
  <TextField className={styles.field} value={typed} onChange={onTypedChange} isRequired isReadOnly={isPending} autoComplete="off" spellCheck="false">
    <Label className={inputLabel}>{label}</Label>
    <Input className={textInput} />
    <Text slot="description" className={styles.hint}>
      {text}
    </Text>
  </TextField>
);

/** The form: a reason, the target typed out where asked, and the two actions. While it sends, nothing that may have the focus is disabled: that would drop it. */
const Fields = (props: FieldsProps) => {
  const { title, description, reasonLabel, reason, onReasonChange, reasonMaxLength, confirmation } = props;
  const { submitLabel, cancelLabel, isSubmitDisabled, isPending, errorMessage, onSubmit, onCancel } = props;
  const blocked = isSubmitDisabled || isPending || !isConfirmed(confirmation);
  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!blocked) onSubmit();
    },
    [blocked, onSubmit],
  );
  return (
    <Form className={frame.stack} onSubmit={handleSubmit}>
      <Heading slot="title" className={frame.title}>
        {title}
      </Heading>
      <p className={frame.description}>{description}</p>
      {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- a modal dialog moves focus to its first field when it opens (WAI-ARIA APG dialog) */}
      <TextField className={styles.field} value={reason} onChange={onReasonChange} maxLength={reasonMaxLength} isRequired isReadOnly={isPending} autoFocus>
        <Label className={inputLabel}>{reasonLabel}</Label>
        <TextArea className={textArea} rows={6} />
      </TextField>
      {confirmation === undefined ? null : <ConfirmationField {...confirmation} isPending={isPending} />}
      {errorMessage === undefined ? null : (
        <p role="alert" className={frame.error}>
          {errorMessage}
        </p>
      )}
      <div className={frame.actions}>
        <Button variant="ghost" onPress={onCancel} isDisabled={isPending}>
          {cancelLabel}
        </Button>
        <Button type="submit" variant="danger" isDisabled={blocked && !isPending} isPending={isPending}>
          {submitLabel}
        </Button>
      </div>
    </Form>
  );
};

/** A destructive action behind a modal that asks for a reason and, where the loss is large, the target's name typed out. */
export const ConfirmDeleteDialog = memo(({ trigger, isOpen, onOpenChange, ...fields }: ConfirmDeleteDialogProps) => {
  const handleCancel = useCallback(() => onOpenChange(false), [onOpenChange]);
  // Under a DialogTrigger the overlay takes its open state from the trigger; alone, from these props.
  const own = trigger === undefined ? { isOpen, onOpenChange } : {};
  const overlay = (
    <ModalOverlay {...own} className={frame.modalOverlay} isDismissable={!fields.isPending} isKeyboardDismissDisabled={fields.isPending}>
      <Modal className={frame.modal}>
        <Dialog role="alertdialog" className={frame.modalDialog}>
          <Fields {...fields} onCancel={handleCancel} />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
  if (trigger === undefined) return overlay;
  return (
    <DialogTrigger isOpen={isOpen} onOpenChange={onOpenChange}>
      {trigger}
      {overlay}
    </DialogTrigger>
  );
});

ConfirmDeleteDialog.displayName = 'ConfirmDeleteDialog';
