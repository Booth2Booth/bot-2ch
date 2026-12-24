import { memo, useCallback } from 'react';
import type { FormEvent } from 'react';
import { Button, Dialog, Form, Heading, Label, ListBox, ListBoxItem, Modal, ModalOverlay, Popover, Select, SelectValue, Text, TextArea, TextField } from 'react-aria-components';
import type { Key } from 'react-aria-components';
import * as styles from './styles.css';

export type MoveDialogProps = {
  readonly title: string;
  readonly currentLabel: string;
  readonly current: string;
  /** Controlled: the app's automaton decides whether the dialog is open. */
  readonly isOpen: boolean;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly destinationLabel: string;
  readonly placeholder: string;
  readonly options: readonly { readonly id: string; readonly label: string }[];
  readonly destination: string | undefined;
  readonly onDestinationChange: (id: string) => void;
  readonly reasonLabel: string;
  readonly reason: string;
  readonly onReasonChange: (reason: string) => void;
  readonly reasonMaxLength: number;
  /** Read out after the destination control: `aria-required` is not allowed on a button. */
  readonly requiredText: string;
  readonly submitLabel: string;
  readonly cancelLabel: string;
  readonly isSubmitDisabled: boolean;
  /** The request is out: nothing can be changed, submitted or dismissed. */
  readonly isPending: boolean;
  readonly errorMessage?: string;
  readonly onSubmit: () => void;
};

type FieldsProps = Omit<MoveDialogProps, 'isOpen' | 'onOpenChange'> & { readonly onCancel: () => void };

type DestinationProps = Pick<MoveDialogProps, 'destinationLabel' | 'placeholder' | 'requiredText' | 'options' | 'destination' | 'onDestinationChange' | 'isPending'>;

const ChevronDownIcon = () => (
  <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className={styles.chevron}>
    <path d="M3 4.5L6 7.5L9 4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" fill="none" />
  </svg>
);

/** A pending trigger keeps the focus but takes no press or key, so the list neither opens nor changes. */
const DestinationSelect = ({ destinationLabel, placeholder, requiredText, options, destination, onDestinationChange, isPending }: DestinationProps) => {
  const handleChange = useCallback(
    (key: Key | null) => {
      // A list already open when the request goes out can still be chosen from.
      if (!isPending && key !== null) onDestinationChange(`${key}`);
    },
    [isPending, onDestinationChange],
  );
  return (
    // oxlint-disable-next-line jsx-a11y/no-autofocus -- a modal dialog moves focus to its first field when it opens (WAI-ARIA APG dialog)
    <Select className={styles.field} value={destination ?? null} onChange={handleChange} placeholder={placeholder} isRequired validationBehavior="aria" autoFocus>
      <Label className={styles.label}>{destinationLabel}</Label>
      <Button className={styles.trigger} isPending={isPending}>
        <SelectValue className={styles.value} />
        <ChevronDownIcon />
      </Button>
      <Text slot="description" className={styles.requiredText}>
        {requiredText}
      </Text>
      <Popover className={styles.popover}>
        <ListBox className={styles.listBox}>
          {options.map((option) => (
            <ListBoxItem key={option.id} id={option.id} className={styles.option}>
              {option.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </Select>
  );
};

/** While it sends, nothing that may have the focus is disabled: that would drop it. */
const Fields = (props: FieldsProps) => {
  const { title, currentLabel, current, reasonLabel, reason, onReasonChange, reasonMaxLength } = props;
  const { submitLabel, cancelLabel, isSubmitDisabled, isPending, errorMessage, onSubmit, onCancel } = props;
  const blocked = isSubmitDisabled || isPending;
  const handleSubmit = useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!blocked) onSubmit();
    },
    [blocked, onSubmit],
  );
  return (
    <Form className={styles.form} onSubmit={handleSubmit}>
      <Heading slot="title" className={styles.title}>
        {title}
      </Heading>
      <dl className={styles.currentRow}>
        <dt className={styles.label}>{currentLabel}</dt>
        <dd className={styles.current}>{current}</dd>
      </dl>
      <DestinationSelect
        destinationLabel={props.destinationLabel}
        placeholder={props.placeholder}
        requiredText={props.requiredText}
        options={props.options}
        destination={props.destination}
        onDestinationChange={props.onDestinationChange}
        isPending={isPending}
      />
      {/* "aria": whether the input is ready is the app's call (isSubmitDisabled), not the browser's. */}
      <TextField className={styles.reasonField} value={reason} onChange={onReasonChange} maxLength={reasonMaxLength} isRequired isReadOnly={isPending} validationBehavior="aria">
        <Label className={styles.reasonLabel}>{reasonLabel}</Label>
        <TextArea className={styles.textArea} rows={3} />
      </TextField>
      {errorMessage === undefined ? null : (
        <p role="alert" className={styles.error}>
          {errorMessage}
        </p>
      )}
      <div className={styles.actions}>
        <Button className={styles.cancel} onPress={onCancel} isDisabled={isPending}>
          {cancelLabel}
        </Button>
        <Button type="submit" className={styles.submit} isDisabled={blocked && !isPending} isPending={isPending}>
          {submitLabel}
        </Button>
      </div>
    </Form>
  );
};

/** A modal that asks where to move something and why. */
export const MoveDialog = memo(({ isOpen, onOpenChange, ...fields }: MoveDialogProps) => {
  const handleCancel = useCallback(() => onOpenChange(false), [onOpenChange]);
  return (
    <ModalOverlay className={styles.overlay} isOpen={isOpen} onOpenChange={onOpenChange} isDismissable={!fields.isPending} isKeyboardDismissDisabled={fields.isPending}>
      <Modal className={styles.modal}>
        <Dialog className={styles.root}>
          <Fields {...fields} onCancel={handleCancel} />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
});

MoveDialog.displayName = 'MoveDialog';
