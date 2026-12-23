import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { useApiClient } from '../../api/api-context';
import type { DeleteEvent, DeleteState } from './machine';
import { createDeleteControl } from './run';
import { forgetDeleted, placeAfter, removeTarget } from './targets';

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
