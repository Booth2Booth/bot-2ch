import { MAX_TOPIC_ASK_CHARS, topicDaysSchema } from '@bot-2ch/domain/thread-topic';
import { TopicDialog } from '@bot-2ch/ui/topic-dialog';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useMemo, useState, useSyncExternalStore } from 'react';
import { useApiClient } from '../../api/api-context';
import { type ApiClient, endTopic, setTopic } from '../../api/client';
import { TOPICS_KEY } from '../../api/queries';
import { useDetachOnUnmount } from '../use-detach-on-unmount';
import { type TopicEvent, type TopicFailure, type TopicInput, type TopicRequest, type TopicState, type TopicTarget, canSubmit } from './machine';
import { createTopicControl } from './run';
import { topicWords } from './words';

export type TopicControl = { readonly state: TopicState; readonly dispatch: (event: TopicEvent) => void };

const sendTopic = async (client: ApiClient, request: TopicRequest): Promise<void> => {
  switch (request.kind) {
    case 'set':
      return setTopic(client, request.threadID, request.ask, request.days);
    case 'end':
      return endTopic(client, request.topicID);
    default: {
      const _exhaustive: never = request;
      return _exhaustive;
    }
  }
};

/** The topic dialog's automaton, with the request and the cache wired in. */
export const useTopicControl = (): TopicControl => {
  const client = useApiClient();
  const queryClient = useQueryClient();
  const [driver] = useState(() =>
    createTopicControl({
      send: async (request) => sendTopic(client, request),
      refresh: () => void queryClient.invalidateQueries({ queryKey: TOPICS_KEY }),
    }),
  );
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
  useDetachOnUnmount(driver.dispatch);
  return useMemo(() => ({ state, dispatch: driver.dispatch }), [state, driver]);
};

type DialogView = { readonly isOpen: false } | { readonly isOpen: true; readonly kind: TopicTarget['kind']; readonly input: TopicInput; readonly isPending: boolean; readonly failure?: TopicFailure };

const CLOSED: DialogView = { isOpen: false };

/** What the dialog shows in each state. */
const viewOf = (state: TopicState): DialogView => {
  switch (state.kind) {
    case 'editing':
      return { isOpen: true, kind: state.target.kind, input: state.input, isPending: false };
    case 'submitting':
      return { isOpen: true, kind: state.request.kind, input: state.input, isPending: true };
    case 'failed':
      return { isOpen: true, kind: state.target.kind, input: state.input, isPending: false, failure: state.failure };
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

type OpenProps = { readonly control: TopicControl; readonly view: Extract<DialogView, { isOpen: true }> };

const OpenTopicDialog = ({ control: { state, dispatch }, view }: OpenProps) => {
  const handleOpenChange = useCallback(
    (isOpen: boolean) => {
      if (!isOpen) dispatch({ kind: 'cancel' });
    },
    [dispatch],
  );
  const handleAsk = useCallback((value: string) => dispatch({ kind: 'askChanged', value }), [dispatch]);
  const handleDays = useCallback((id: string) => dispatch({ kind: 'daysChanged', days: topicDaysSchema.parse(Number(id)) }), [dispatch]);
  const handleSubmit = useCallback(() => dispatch({ kind: 'submit' }), [dispatch]);
  const common = {
    isOpen: true,
    onOpenChange: handleOpenChange,
    cancelLabel: topicWords.cancelLabel,
    isPending: view.isPending,
    errorMessage: view.failure === undefined ? undefined : topicWords.failures[view.failure],
    onSubmit: handleSubmit,
  };
  if (view.kind === 'end') return <TopicDialog {...common} kind="end" {...topicWords.end} />;
  return (
    <TopicDialog
      {...common}
      kind="set"
      {...topicWords.set}
      ask={view.input.ask}
      onAskChange={handleAsk}
      askMaxLength={MAX_TOPIC_ASK_CHARS}
      days={String(view.input.days)}
      onDaysChange={handleDays}
      isSubmitDisabled={!canSubmit(state)}
    />
  );
};

/** Asks an admin what to say and for how long, or whether to end; the automaton does the rest. */
export const ThreadTopicDialog = ({ control }: { readonly control: TopicControl }) => {
  const view = viewOf(control.state);
  return view.isOpen ? <OpenTopicDialog control={control} view={view} /> : null;
};
