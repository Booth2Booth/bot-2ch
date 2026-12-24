import { useEffect, useRef } from 'react';

/**
 * Dispatches `detached` once the control is really gone: the cleanup waits a microtask, so StrictMode's
 * unmount / mount (which mounts again before it runs) keeps the dialog.
 */
export const useDetachOnUnmount = (dispatch: (event: { readonly kind: 'detached' }) => void): void => {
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
