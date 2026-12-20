import { MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { ToggleButton } from 'react-aria-components';
import { useApiClient } from '../../api/api-context';
import { fetchPushKey, registerPush, unregisterPush } from '../../api/client';
import { browserPushDeps } from '../browser';
import type { PushPlatform } from '../browser';
import type { FailedReason, PushState } from '../machine';
import { createPushDriver } from '../run';
import type { PushDeps } from '../run';
import * as styles from './styles.css';

const FAILURE_TEXT: Record<FailedReason, string> = {
  taken: 'このブラウザは別のアカウントで登録されています',
  limit: `このアカウントで通知を受け取れる端末は ${MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL} 台までです。使っていない端末で通知を止めてください`,
  unavailable: 'このサーバーは通知に対応していません',
  failed: '通知の設定に失敗しました。もう一度押してください',
  kept: 'この端末への通知は止めました（ブラウザに残った登録からは、通知は届きません）',
};

const LABEL = '通知を受け取る';

/** Pressed means notifications are on; the name stays the same (WAI-ARIA toggle button). */
const pressedOf = (state: PushState): boolean => state.kind === 'on' || state.kind === 'unsubscribing' || (state.kind === 'failed' && state.from.kind === 'on');

const busy = (state: PushState): boolean => state.kind === 'subscribing' || state.kind === 'unsubscribing';

const Note = ({ children }: { readonly children: string }) => <p className={styles.note}>{children}</p>;

const ToggleView = ({ state, onPress }: { readonly state: PushState; readonly onPress: () => void }) => (
  <div className={styles.root}>
    <ToggleButton className={styles.toggle} isSelected={pressedOf(state)} isDisabled={busy(state)} aria-busy={busy(state)} onChange={onPress}>
      {LABEL}
    </ToggleButton>
    <output className={styles.note}>{state.kind === 'failed' ? FAILURE_TEXT[state.reason] : ''}</output>
  </div>
);

/** The settled states that explain instead of offering a button. */
const NOTES: Partial<Record<PushState['kind'], string>> = {
  needsInstall: 'ホーム画面に追加すると通知を受け取れます',
  denied: '通知はブラウザの設定で止められています',
};

const HIDDEN: ReadonlySet<PushState['kind']> = new Set(['idle', 'checking', 'unsupported']);

const View = ({ state, onPress }: { readonly state: PushState; readonly onPress: () => void }) => {
  if (HIDDEN.has(state.kind)) return null;
  const note = NOTES[state.kind];
  return note === undefined ? <ToggleView state={state} onPress={onPress} /> : <Note>{note}</Note>;
};

/** This browser's Web Push setting (design §9): an exception to the read-only UI, like the admin board delete. */
export const NotifyToggle = ({ makeDeps }: { readonly makeDeps: () => PushDeps }) => {
  const [driver] = useState(() => createPushDriver(makeDeps));
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: the browser's push state exists only after hydration; the server render stays empty
    driver.dispatch({ kind: 'mounted' });
  }, [driver]);
  const [press] = useState(() => () => driver.dispatch({ kind: 'pressed' }));
  return <View state={state} onPress={press} />;
};

/** Reading window.localStorage itself throws where site data is blocked. */
const localStorageOrUndefined = (): Storage | undefined => {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
};

/** navigator / window as the push adapter sees them; read only in the browser, on the first effect. */
const readPlatform = (): PushPlatform => ({
  userAgent: navigator.userAgent,
  platform: navigator.platform,
  maxTouchPoints: navigator.maxTouchPoints,
  standalone: window.matchMedia('(display-mode: standalone)').matches || ('standalone' in navigator && navigator.standalone === true),
  serviceWorker: 'serviceWorker' in navigator ? navigator.serviceWorker : undefined,
  hasPushManager: 'PushManager' in window,
  notification: 'Notification' in window ? { permission: Notification.permission, requestPermission: async () => Notification.requestPermission() } : undefined,
  storage: localStorageOrUndefined(),
});

/** The header's button, wired to this site's API. */
export const SiteNotifyToggle = () => {
  const client = useApiClient();
  const [makeDeps] = useState(
    () => () =>
      browserPushDeps(readPlatform(), {
        fetchKey: async () => fetchPushKey(client),
        register: async (subscription) => registerPush(client, subscription),
        unregister: async (endpoint) => unregisterPush(client, endpoint),
      }),
  );
  return <NotifyToggle makeDeps={makeDeps} />;
};
