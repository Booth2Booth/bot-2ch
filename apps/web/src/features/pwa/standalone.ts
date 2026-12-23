/** Whether the page runs as an installed app: `display-mode: standalone`, or iOS's own navigator.standalone. */
export const isStandalone = (): boolean => window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && navigator.standalone === true);
