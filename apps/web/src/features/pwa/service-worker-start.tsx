import { useEffect } from 'react';
import { registerServiceWorker } from './service-worker';

/** Registers /sw.js once the page runs in the browser, apart from the notification button (offline page for every reader). */
export const ServiceWorkerStart = () => {
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: service workers exist only in the browser; registering here, not in the notification button, keeps the offline page for readers who denied notifications
    void registerServiceWorker('serviceWorker' in navigator ? navigator.serviceWorker : undefined);
  }, []);
  return null;
};
