/** The part of navigator.serviceWorker the app start needs. */
export type ServiceWorkerHost = { readonly register: (url: string) => Promise<unknown> } | undefined;

export type ServiceWorkerRegistration = 'registered' | 'failed' | 'unsupported';

/** Registered at app start, apart from the notification button, so the offline page works with notifications denied. */
export const registerServiceWorker = async (host: ServiceWorkerHost): Promise<ServiceWorkerRegistration> => {
  if (host === undefined) return 'unsupported';
  try {
    await host.register('/sw.js');
    return 'registered';
  } catch {
    return 'failed';
  }
};
