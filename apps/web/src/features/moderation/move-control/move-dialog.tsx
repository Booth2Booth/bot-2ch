import { boardSlugSchema } from '@bot-2ch/domain/schemas';
import { MoveDialog } from '@bot-2ch/ui/move-dialog';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useApiClient } from '../../api/api-context';
import { boardActivityQueryOptions } from '../../api/social';
import { useDetachOnUnmount } from '../use-detach-on-unmount';
import type { MoveEvent, MoveFailure, MoveInput, MoveState, MoveTarget } from './machine';
import { createMoveControl } from './run';
import { type Destinations, destinationsOf, rereadBoards, relocate, sendMove, submittable } from './targets';
import { currentLabelOf, errorOf, moveWords, placeholderOf } from './words';

export type MoveControl = { readonly state: MoveState; readonly dispatch: (event: MoveEvent) => void };

/** The move dialog's automaton, with the request, the caches and the navigation wired in. */
export const useMoveControl = (): MoveControl => {
  const client = useApiClient();
  const queryClient = useQueryClient();
  // Read only by `follow`: a thread view drawn without a router (its tests) has none.
  const router = useRouter({ warn: false });
  const [driver] = useState(() =>
    createMoveControl({
      move: async (move) => sendMove(client, move),
      relocate: (move) => relocate(queryClient, move),
      reread: () => rereadBoards(queryClient),
      follow: ({ to, threadID }) =>
        // The same page under another URL: the reader keeps their place, search and hash.
        void router.navigate({
          to: '/$board/$threadId',
          params: { board: to, threadId: threadID },
          search: true,
          hash: true,
          replace: true,
          resetScroll: false,
          hashScrollIntoView: false,
        }),
    }),
  );
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
  useDetachOnUnmount(driver.dispatch);
  return useMemo(() => ({ state, dispatch: driver.dispatch }), [state, driver]);
};

/** The bound of domain reasonSchema (text(500)); the server checks it again. */
const REASON_MAX = 500;

type DialogView = { readonly isOpen: false } | { readonly isOpen: true; readonly target: MoveTarget; readonly input: MoveInput; readonly isPending: boolean; readonly failure?: MoveFailure };

const CLOSED: DialogView = { isOpen: false };

/** What the dialog shows in each state. */
const viewOf = (state: MoveState): DialogView => {
  switch (state.kind) {
    case 'editing':
      return { isOpen: true, target: state.target, input: state.input, isPending: false };
    case 'submitting':
      return { isOpen: true, target: state.move, input: state.move, isPending: true };
    case 'failed':
      return { isOpen: true, target: state.target, input: state.input, isPending: false, failure: state.failure };
    case 'idle':
    case 'done':
    case 'detached':
      return CLOSED;
    default: {
      const _exhaustive: never = state;
      return _exhaustive;
    }
  }
};

type Props = { readonly control: MoveControl; readonly title: string };

type OpenProps = Props & { readonly view: Extract<DialogView, { isOpen: true }> };

const NO_OPTIONS: readonly never[] = [];

const optionsIn = (destinations: Destinations) => (destinations.kind === 'listed' ? destinations.options : NO_OPTIONS);

/** Mounted while open, so the boards are read only then, and again each time it is opened after a failure. */
const OpenMoveDialog = ({ control: { state, dispatch }, title, view }: OpenProps) => {
  const client = useApiClient();
  const { data, isFetchedAfterMount } = useQuery(boardActivityQueryOptions(client));
  const { from } = view.target;
  const destinations = useMemo(() => destinationsOf({ data, isFetchedAfterMount }, from), [data, isFetchedAfterMount, from]);
  const words = useMemo(() => moveWords(title), [title]);
  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) dispatch({ kind: 'cancel' });
    },
    [dispatch],
  );
  const handleDestination = useCallback((id: string) => dispatch({ kind: 'destinationChanged', to: boardSlugSchema.parse(id) }), [dispatch]);
  const handleReason = useCallback((value: string) => dispatch({ kind: 'reasonChanged', value }), [dispatch]);
  const handleSubmit = useCallback(() => dispatch({ kind: 'submit' }), [dispatch]);
  return (
    <MoveDialog
      title={words.title}
      currentLabel={words.currentLabel}
      current={currentLabelOf(data, from)}
      isOpen
      onOpenChange={handleOpenChange}
      destinationLabel={words.destinationLabel}
      placeholder={placeholderOf(words, destinations.kind)}
      requiredText={words.requiredText}
      options={optionsIn(destinations)}
      destination={view.input.to}
      onDestinationChange={handleDestination}
      reasonLabel={words.reasonLabel}
      reason={view.input.reason}
      onReasonChange={handleReason}
      reasonMaxLength={REASON_MAX}
      submitLabel={words.submitLabel}
      cancelLabel={words.cancelLabel}
      isSubmitDisabled={!submittable(state, destinations)}
      isPending={view.isPending}
      errorMessage={errorOf(words, destinations.kind, view.failure)}
      onSubmit={handleSubmit}
    />
  );
};

/** Asks an admin where the thread goes and why; the automaton does the rest. */
export const ThreadMoveDialog = ({ control, title }: Props) => {
  const view = viewOf(control.state);
  return view.isOpen ? <OpenMoveDialog control={control} title={title} view={view} /> : null;
};
