import type { PushPlatform } from './browser';

/** Reading window.localStorage itself throws where site data is blocked. */
const localStorageOrUndefined = (): Storage | undefined => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};

/** navigator / window as the push adapter sees them; read only in the browser, on the first effect. */
export const readPlatform = (): PushPlatform => ({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  maxTouchPoints: navigator.maxTouchPoints,
  standalone: window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && navigator.standalone === true),
  serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
  hasPushManager: 'PushManager' in window,
  notification: 'Notification' in window ? { permission: Notification.permission, requestPermission: async () => Notification.requestPermission() } : undefined,
  storage: localStorageOrUndefined(),
});
