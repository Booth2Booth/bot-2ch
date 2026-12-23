import { ConfirmDeleteDialog } from '@bot-2ch/ui/confirm-delete-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useApiClient } from '../../api/api-context';
import { type DeleteEvent, type DeleteInput, type DeleteState, type DeleteTarget, canSubmit } from './machine';
import { createDeleteControl } from './run';
import { forgetDeleted, placeAfter, removeTarget } from './targets';
import type { DeleteWords } from './words';

export type DeleteControl = { readonly state: DeleteState; readonly dispatch: (event: DeleteEvent) => void };

/**
 * Dispatches `detached` once the control is really gone: the cleanup waits a microtask, so StrictMode's
 * unmount / mount (which mounts again before it runs) keeps the dialog.
 */
const useDetachOnUnmount = (dispatch: (event: DeleteEvent) => void): void => {
  const mounts = useRef(0);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: the component's lifetime is the external event; the cleanup only dispatches `detached`
    // into the automaton, which decides what a late answer does (the counter only filters StrictMode's remount).
    mounts.current = mounts.current + 1;
    return () => {
      mounts.current = mounts.current - 1;
      queueMicrotask(() => {
        if (mounts.current === 0) dispatch({ kind: 'detached' });
      });
    };
  }, [dispatch]);
};

/** The delete dialog's automaton, with the request, the caches and the navigation wired in. Key the caller by its page. */
export const useDeleteControl = (): DeleteControl => {
  const client = useApiClient();
  const queryClient = useQueryClient();
  // Read only by `leave`: a thread view drawn without a router (its tests) has none.
  const router = useRouter({ warn: false });
  const [driver] = useState(() =>
    createDeleteControl({
      remove: async (deletion) => removeTarget(client, deletion),
      forget: (deletion) => forgetDeleted(queryClient, deletion, Date.now()),
      leave: (target) => {
        const place = placeAfter(target);
        if (place !== undefined) void router.navigate(place);
      },
    }),
  );
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
  useDetachOnUnmount(driver.dispatch);
  return useMemo(() => ({ state, dispatch: driver.dispatch }), [state, driver]);
};

/** The bound of domain reasonSchema (text(500)); the server checks it again. */
const REASON_MAX = 500;

type DialogView = { readonly isOpen: boolean; readonly input: DeleteInput; readonly isPending: boolean; readonly error?: string };

const EMPTY: DeleteInput = { reason: '', typed: '' };

/** What the dialog shows in each state. */
const viewOf = (state: DeleteState, words: DeleteWords): DialogView => {
  switch (state.kind) {
    case 'idle':
      return { isOpen: false, input: EMPTY, isPending: false };
    case 'confirming':
      return { isOpen: true, input: state.input, isPending: false };
    case 'submitting':
      return { isOpen: true, input: state.input, isPending: true };
    case 'failed':
      return { isOpen: true, input: state.input, isPending: false, error: words.failures[state.failure] };
    case 'done':
      return { isOpen: true, input: EMPTY, isPending: true };
    case 'detached':
      return { isOpen: false, input: EMPTY, isPending: false };
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

type Props = {
  readonly control: DeleteControl;
  readonly words: DeleteWords;
  /** The button that opens it on `target`; without one, the page dispatches `open` itself. Keep both stable. */
  readonly opener?: { readonly trigger: ReactNode; readonly target: DeleteTarget };
  /** What the admin types to confirm, where the loss is large. Keep it stable. */
  readonly confirm?: { readonly text: string; readonly label: string };
};

/** Asks an admin for a reason before a board, a thread or a post goes; the automaton does the rest. */
export const DeleteDialog = ({ control: { state, dispatch }, words, opener, confirm }: Props) => {
  const view = viewOf(state, words);
  const { typed } = view.input;
  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) dispatch({ kind: 'cancel' });
      else if (opener !== undefined) dispatch({ kind: 'open', target: opener.target });
    },
    [dispatch, opener],
  );
  const handleReason = useCallback((value: string) => dispatch({ kind: 'reasonChanged', value }), [dispatch]);
  const handleTyped = useCallback((value: string) => dispatch({ kind: 'typedChanged', value }), [dispatch]);
  const handleSubmit = useCallback(() => dispatch({ kind: 'submit' }), [dispatch]);
  const confirmation = useMemo(() => (confirm === undefined ? undefined : { ...confirm, typed, onTypedChange: handleTyped }), [confirm, typed, handleTyped]);
  return (
    <ConfirmDeleteDialog
      trigger={opener?.trigger}
      title={words.title}
      description={words.description}
      isOpen={view.isOpen}
      onOpenChange={handleOpenChange}
      reasonLabel={words.reasonLabel}
      reason={view.input.reason}
      onReasonChange={handleReason}
      reasonMaxLength={REASON_MAX}
      confirmation={confirmation}
      submitLabel={words.submitLabel}
      cancelLabel={words.cancelLabel}
      isSubmitDisabled={!canSubmit(state)}
      isPending={view.isPending}
      errorMessage={view.error}
      onSubmit={handleSubmit}
    />
  );
};
