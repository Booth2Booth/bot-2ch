import { memo, useCallback, useId } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Dialog, Form, Heading, Label, Modal, ModalOverlay, Radio, RadioGroup, TextArea, TextField } from 'react-aria-components';
import { Button } from '../button';
import * as choices from '../button-group/styles.css';
import * as frame from '../dialog/styles.css';
import { textArea } from '../field-row/styles.css';
import * as grid from '../move-dialog/styles.css';
import { cx } from '#styled/css';
import * as styles from './styles.css';

type CommonProps = {
  readonly title: string;
  /** Controlled: the app's automaton decides whether the dialog is open. */
  readonly isOpen: boolean;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly submitLabel: string;
  readonly cancelLabel: string;
  /** The request is out: nothing can be changed, submitted or dismissed. */
  readonly isPending: boolean;
  readonly errorMessage?: string;
  readonly onSubmit: () => void;
};

type SetProps = {
  readonly kind: 'set';
  readonly askLabel: string;
  readonly ask: string;
  readonly onAskChange: (ask: string) => void;
  readonly askMaxLength: number;
  readonly daysLabel: string;
  readonly dayOptions: readonly { readonly id: string; readonly label: string }[];
  readonly days: string;
  readonly onDaysChange: (id: string) => void;
  readonly isSubmitDisabled: boolean;
};

type EndProps = { readonly kind: 'end'; readonly description: string };

export type TopicDialogProps = CommonProps & (SetProps | EndProps);

type ActionsProps = Pick<CommonProps, 'submitLabel' | 'cancelLabel' | 'isPending'> & {
  readonly isSubmitDisabled: boolean;
  readonly onCancel: () => void;
  readonly className: string;
};

/** While it sends, nothing that may have the focus is disabled: that would drop it. */
const Actions = ({ submitLabel, cancelLabel, isPending, isSubmitDisabled, onCancel, className }: ActionsProps) => (
  <div className={className}>
    <Button variant="ghost" onPress={onCancel} isDisabled={isPending}>
      {cancelLabel}
    </Button>
    <Button type="submit" variant="primary" isDisabled={isSubmitDisabled && !isPending} isPending={isPending}>
      {submitLabel}
    </Button>
  </div>
);

type FailureProps = { readonly message: string | undefined; readonly className: string };

const Failure = ({ message, className }: FailureProps) =>
  message === undefined ? null : (
    <p role="alert" className={className}>
      {message}
    </p>
  );

const useSubmit = (isBlocked: boolean, onSubmit: () => void) =>
  useCallback(
    (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!isBlocked) onSubmit();
    },
    [isBlocked, onSubmit],
  );

type SetFieldsProps = Omit<CommonProps, 'isOpen' | 'onOpenChange'> & SetProps & { readonly onCancel: () => void };

const SetFields = (props: SetFieldsProps) => {
  const { title, askLabel, ask, onAskChange, askMaxLength, daysLabel, dayOptions, days, onDaysChange } = props;
  const { submitLabel, cancelLabel, isSubmitDisabled, isPending, errorMessage, onSubmit, onCancel } = props;
  const handleSubmit = useSubmit(isSubmitDisabled || isPending, onSubmit);
  return (
    <Form className={grid.form} onSubmit={handleSubmit}>
      <Heading slot="title" className={cx(frame.title, grid.wide)}>
        {title}
      </Heading>
      {/* "aria": whether the input is ready is the app's call (isSubmitDisabled), not the browser's. */}
      {/* oxlint-disable-next-line jsx-a11y/no-autofocus -- a modal dialog moves focus to its first field when it opens (WAI-ARIA APG dialog) */}
      <TextField className={grid.reasonField} value={ask} onChange={onAskChange} maxLength={askMaxLength} isRequired isReadOnly={isPending} validationBehavior="aria" autoFocus>
        <Label className={grid.reasonLabel}>{askLabel}</Label>
        <TextArea className={textArea} rows={3} />
      </TextField>
      <RadioGroup className={grid.field} value={days} onChange={onDaysChange} isReadOnly={isPending} orientation="horizontal">
        <Label className={grid.label}>{daysLabel}</Label>
        <div className={choices.group}>
          {dayOptions.map((option) => (
            <Radio key={option.id} value={option.id} className={cx(choices.button, styles.period)}>
              {option.label}
            </Radio>
          ))}
        </div>
      </RadioGroup>
      <Failure message={errorMessage} className={cx(frame.error, grid.wide)} />
      <Actions className={cx(frame.actions, grid.wide)} submitLabel={submitLabel} cancelLabel={cancelLabel} isPending={isPending} isSubmitDisabled={isSubmitDisabled} onCancel={onCancel} />
    </Form>
  );
};

type EndFieldsProps = Omit<CommonProps, 'isOpen' | 'onOpenChange'> & EndProps & { readonly onCancel: () => void; readonly descriptionID: string };

const EndFields = (props: EndFieldsProps) => {
  const { title, description, descriptionID, submitLabel, cancelLabel, isPending, errorMessage, onSubmit, onCancel } = props;
  const handleSubmit = useSubmit(isPending, onSubmit);
  return (
    <Form className={frame.stack} onSubmit={handleSubmit}>
      <Heading slot="title" className={frame.title}>
        {title}
      </Heading>
      <p id={descriptionID} className={frame.description}>
        {description}
      </p>
      <Failure message={errorMessage} className={frame.error} />
      <Actions className={frame.actions} submitLabel={submitLabel} cancelLabel={cancelLabel} isPending={isPending} isSubmitDisabled={false} onCancel={onCancel} />
    </Form>
  );
};

type FrameProps = Pick<CommonProps, 'isOpen' | 'onOpenChange' | 'isPending'> & {
  /** Left out, it is a plain dialog. */
  readonly role?: 'alertdialog';
  readonly describedBy?: string;
  readonly children: ReactNode;
};

const Framed = ({ isOpen, onOpenChange, isPending, role, describedBy, children }: FrameProps) => (
  <ModalOverlay className={frame.modalOverlay} isOpen={isOpen} onOpenChange={onOpenChange} isDismissable={!isPending} isKeyboardDismissDisabled={isPending}>
    <Modal className={frame.modal}>
      <Dialog role={role} aria-describedby={describedBy} className={frame.modalDialog}>
        {children}
      </Dialog>
    </Modal>
  </ModalOverlay>
);

/** A modal that asks what to say and for how long, or only whether to end. */
export const TopicDialog = memo((props: TopicDialogProps) => {
  const { isOpen, onOpenChange, isPending } = props;
  const descriptionID = useId();
  const handleCancel = useCallback(() => onOpenChange(false), [onOpenChange]);
  switch (props.kind) {
    case 'set':
      return (
        <Framed isOpen={isOpen} onOpenChange={onOpenChange} isPending={isPending}>
          <SetFields {...props} onCancel={handleCancel} />
        </Framed>
      );
    case 'end':
      return (
        <Framed role="alertdialog" describedBy={descriptionID} isOpen={isOpen} onOpenChange={onOpenChange} isPending={isPending}>
          <EndFields {...props} onCancel={handleCancel} descriptionID={descriptionID} />
        </Framed>
      );
    default: {
      const _exhaustive: never = props;
      return _exhaustive;
    }
  }
});

TopicDialog.displayName = 'TopicDialog';
