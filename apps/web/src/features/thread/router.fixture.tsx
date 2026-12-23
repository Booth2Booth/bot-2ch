import { type RouterHistory, RouterContextProvider, createBrowserHistory, createRootRoute, createRouter } from '@tanstack/react-router';
import { type ReactNode, useEffect, useState } from 'react';

const routerOf = (history: RouterHistory) => createRouter({ routeTree: createRootRoute(), history });

/** The app's router over the test page's own history, without its routes: a thread view alone under test. */
export const TestRouter = ({ children }: { readonly children: ReactNode }) => {
  const [router] = useState(() => routerOf(createBrowserHistory()));
  useEffect(
    // USEEFFECT_JUSTIFICATION: a browser history patches window.history; the test gives it back on unmount
    () => () => router.history.destroy(),
    [router],
  );
  return <RouterContextProvider router={router as never}>{children}</RouterContextProvider>;
};
