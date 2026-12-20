import { MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Dialog, DialogTrigger, Heading, Popover, ToggleButton, Tooltip, TooltipTrigger } from 'react-aria-components';
import { useApiClient } from '../../api/api-context';
import { fetchPushKey, registerPush, unregisterPush } from '../../api/client';
import { browserPushDeps } from '../browser';
import type { PushPlatform } from '../browser';
import type { FailedReason, PushState } from '../machine';
import { AddToHomeIcon, AppIcon, BellIcon, type BellLook, NextIcon, ShareIcon, WarningIcon } from '../notify-icons';
import { createPushDriver } from '../run';
import type { PushDeps } from '../run';
import * as styles from './styles.css';

const FAILURE_TEXT: Record<FailedReason, string> = {
  taken: 'このブラウザは別のアカウントで登録されています',
  limit: `このアカウントで通知を受け取れる端末は ${MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL} 台までです。使っていない端末で通知を止めてください`,
  unavailable: 'このサーバーは通知に対応していません',
  failed: '通知の設定に失敗しました。もう一度押してください',
  kept: 'この端末への通知は止めました（ブラウザに残った登録からは、通知は届きません）',
  unsynced: 'サーバーの登録を確かめられませんでした。押すとこの端末の通知を止めます（再読み込みで確かめ直します）',
};

const LABEL = '通知を受け取る';

/** Pressed means notifications are on; the name stays the same (WAI-ARIA toggle button). */
const pressedOf = (state: PushState): boolean => state.kind === 'on' || state.kind === 'unsubscribing' || (state.kind === 'failed' && state.from.kind === 'on');

/** While busy the button stays focusable (aria-disabled, not isDisabled); the machine itself ignores presses then. */
const busy = (state: PushState): boolean => state.kind === 'subscribing' || state.kind === 'unsubscribing';

/** A failure, or the iPhone's install steps, is something the reader has not seen yet: the bell carries a dot. */
const needsAttention = (state: PushState): boolean => state.kind === 'failed' || state.kind === 'needsInstall';

const bellLook = (state: PushState): BellLook => {
  if (state.kind === 'denied') return 'blocked';
  return pressedOf(state) ? 'on' : 'off';
};

const BELL_STATE: Record<BellLook, string> = { on: 'オン', off: 'オフ', blocked: 'ブロック中' };

const bellLabel = (state: PushState): string => `通知: ${BELL_STATE[bellLook(state)]}${needsAttention(state) ? '（要確認）' : ''}`;

type OpenHint = { readonly label: string | null; readonly choose: (label: string | null) => void };

/** The popover shows one hint's tooltip at a time: a tap on another icon moves it there (taps do not blur). */
const OpenHintContext = createContext<OpenHint>({ label: null, choose: () => undefined });

const OneHintAtATime = ({ children }: { readonly children: ReactNode }) => {
  const [label, choose] = useState<string | null>(null);
  const value = useMemo(() => ({ label, choose }), [label]);
  return <OpenHintContext value={value}>{children}</OpenHintContext>;
};

type IconHintProps = { readonly label: string; readonly isWarning?: boolean; readonly takesLostFocus?: boolean; readonly children: ReactNode };

/**
 * An icon that says what it means by its name and a tooltip. A press opens the tooltip too, since a phone
 * has no hover and a tap does not count as the keyboard focus that opens one.
 */
const IconHint = ({ label, isWarning = false, takesLostFocus = false, children }: IconHintProps) => {
  const openHint = use(OpenHintContext);
  const isOpen = openHint.label === label;
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: imperative DOM focus, for when the control that had it was replaced by this icon
    if (takesLostFocus && document.activeElement === document.body) buttonRef.current?.focus();
  }, [takesLostFocus]);
  const { choose } = openHint;
  const open = useCallback(() => choose(label), [choose, label]);
  const handleOpenChange = useCallback(
    (next: boolean) => {
      if (next) choose(label);
      else if (isOpen) choose(null);
    },
    [choose, label, isOpen],
  );
  return (
    <TooltipTrigger isOpen={isOpen} onOpenChange={handleOpenChange} delay={300} closeDelay={0} shouldCloseOnPress={false}>
      <Button className={styles.hint} aria-label={label} data-warning={isWarning ? '' : undefined} ref={buttonRef} onPress={open}>
        {children}
      </Button>
      <Tooltip className={styles.tooltip} placement="bottom" offset={6}>
        {label}
      </Tooltip>
    </TooltipTrigger>
  );
};

const ToggleView = ({ state, onPress }: { readonly state: PushState; readonly onPress: () => void }) => (
  <div className={styles.root} aria-busy={busy(state)}>
    <ToggleButton className={styles.toggle} isSelected={pressedOf(state)} aria-disabled={busy(state) || undefined} onChange={onPress}>
      <BellIcon look={pressedOf(state) ? 'on' : 'off'} />
      <span className={styles.srOnly}>{LABEL}</span>
    </ToggleButton>
    {state.kind === 'failed' ? (
      <IconHint label={FAILURE_TEXT[state.reason]} isWarning>
        <WarningIcon />
      </IconHint>
    ) : null}
    <output className={styles.srOnly}>{state.kind === 'failed' ? FAILURE_TEXT[state.reason] : ''}</output>
  </div>
);

const INSTALL_STEPS = [
  { label: 'Safari の「共有」ボタンを押す', icon: <ShareIcon /> },
  { label: '「ホーム画面に追加」を選ぶ', icon: <AddToHomeIcon /> },
  { label: 'ホーム画面に追加した bot-2ch を開き、このボタンを押す', icon: <AppIcon /> },
] as const;

const LAST_STEP = INSTALL_STEPS.length - 1;

/** iOS / iPadOS offer Web Push only to a home-screen app: the way there, one icon per step. */
const InstallSteps = () => (
  <ol className={styles.steps} aria-label="ホーム画面に追加すると通知を受け取れます">
    {INSTALL_STEPS.map((step, index) => (
      <li key={step.label} className={styles.step}>
        <IconHint label={step.label}>{step.icon}</IconHint>
        {index < LAST_STEP ? <NextIcon /> : null}
      </li>
    ))}
  </ol>
);

const DENIED = '通知はブラウザの設定で止められています';

const Panel = ({ state, onPress }: { readonly state: PushState; readonly onPress: () => void }) => {
  if (state.kind === 'needsInstall') return <InstallSteps />;
  if (state.kind === 'denied') {
    // It replaces the toggle that had focus when the prompt was refused, so it takes the focus over.
    return (
      <IconHint label={DENIED} takesLostFocus>
        <BellIcon look="blocked" />
      </IconHint>
    );
  }
  return <ToggleView state={state} onPress={onPress} />;
};

const HIDDEN: ReadonlySet<PushState['kind']> = new Set(['idle', 'checking', 'unsupported']);

/** One trigger for every visible state, so the popover stays open while the state moves (off, subscribing, on). */
const View = ({ state, onPress }: { readonly state: PushState; readonly onPress: () => void }) => {
  if (HIDDEN.has(state.kind)) return null;
  return (
    <DialogTrigger>
      <Button className={styles.bell} aria-label={bellLabel(state)} data-look={bellLook(state)}>
        <BellIcon look={bellLook(state)} />
        <span className={styles.dot} data-attention={needsAttention(state) ? '' : undefined} />
      </Button>
      <Popover className={styles.popover} placement="bottom end" offset={6}>
        <Dialog className={styles.dialog}>
          <Heading className={styles.heading} slot="title">
            通知
          </Heading>
          <OneHintAtATime>
            <Panel state={state} onPress={onPress} />
          </OneHintAtATime>
        </Dialog>
      </Popover>
    </DialogTrigger>
  );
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
