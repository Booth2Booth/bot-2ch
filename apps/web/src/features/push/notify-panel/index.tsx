import { MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import { AddToHomeIcon, AppIcon, BellBlockedIcon, BellOffIcon, BellOnIcon, ChevronRightIcon, SafariShareIcon, WarningIcon } from '@bot-2ch/ui/icons';
import { tooltip } from '@bot-2ch/ui/tooltip';
import { createContext, type ReactNode, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Dialog, Heading, Popover, type PopoverProps, ToggleButton, Tooltip, TooltipTrigger } from 'react-aria-components';
import { useApiClient } from '../../api/api-context';
import { fetchPushKey, registerPush, unregisterPush } from '../../api/client';
import { browserPushDeps } from '../browser';
import { readPlatform } from '../platform';
import type { FailedReason, PushState } from '../machine';
import { onShown } from '../on-shown';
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

const ATTENTION = '要確認';

/** Pressed means notifications are on; the name stays the same (WAI-ARIA toggle button). */
const pressedOf = (state: PushState): boolean => state.kind === 'on' || state.kind === 'renewing' || state.kind === 'unsubscribing' || (state.kind === 'failed' && state.from.kind === 'on');

/** While busy the button stays focusable (aria-disabled, not isDisabled); the machine itself ignores presses then. */
const busy = (state: PushState): boolean => state.kind === 'subscribing' || state.kind === 'renewing' || state.kind === 'unsubscribing';

/** A failure, or the iPhone's install steps, is something the reader has not seen yet: the menu button carries a dot. */
export const needsAttention = (state: PushState): boolean => state.kind === 'failed' || state.kind === 'needsInstall';

type BellLook = 'on' | 'off' | 'blocked';

const BELLS = { on: BellOnIcon, off: BellOffIcon, blocked: BellBlockedIcon } as const satisfies Record<BellLook, typeof BellOnIcon>;

const bellLook = (state: PushState): BellLook => {
  if (state.kind === 'denied') return 'blocked';
  return pressedOf(state) ? 'on' : 'off';
};

/** The bell of a state: on, off, or blocked by the browser. */
export const NotifyIcon = ({ state, size }: { readonly state: PushState; readonly size?: number }) => {
  const Bell = BELLS[bellLook(state)];
  return <Bell size={size} />;
};

const BELL_STATE: Record<BellLook, string> = { on: 'オン', off: 'オフ', blocked: 'ブロック中' };

const UNANSWERED: ReadonlySet<PushState['kind']> = new Set(['idle', 'checking']);

/** Whether the browser has yet to say if notifications are on. */
export const isUnanswered = (state: PushState): boolean => UNANSWERED.has(state.kind);

const statusOf = (state: PushState): string => `通知: ${isUnanswered(state) ? '確認中' : BELL_STATE[bellLook(state)]}`;

export const notifyLabel = (state: PushState): string => `${statusOf(state)}${needsAttention(state) ? `（${ATTENTION}）` : ''}`;

type OpenHint = { readonly label: string | null; readonly choose: (label: string | null) => void };

/** The popover shows one hint's tooltip at a time: a tap on another icon moves it there (taps do not blur). */
const OpenHintContext = createContext<OpenHint>({ label: null, choose: () => undefined });

const OneHintAtATime = ({ children }: { readonly children: ReactNode }) => {
  const [label, choose] = useState<string | null>(null);
  const value = useMemo(() => ({ label, choose }), [label]);
  return <OpenHintContext value={value}>{children}</OpenHintContext>;
};

type IconHintProps = {
  readonly label: string;
  /** The tooltip's words, when the name is a short one for words said elsewhere. */
  readonly tip?: string;
  readonly isWarning?: boolean;
  readonly takesLostFocus?: boolean;
  readonly children: ReactNode;
};

/**
 * An icon that says what it means by its name and a tooltip. A press opens the tooltip too, since a phone
 * has no hover and a tap does not count as the keyboard focus that opens one.
 */
const IconHint = ({ label, tip = label, isWarning = false, takesLostFocus = false, children }: IconHintProps) => {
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
      <Tooltip className={tooltip} placement="bottom" offset={8}>
        {tip}
      </Tooltip>
    </TooltipTrigger>
  );
};

const ToggleView = ({ state, onPress }: { readonly state: PushState; readonly onPress: () => void }) => (
  <div className={styles.root} aria-busy={busy(state)}>
    <ToggleButton className={styles.toggle} isSelected={pressedOf(state)} aria-disabled={busy(state) || undefined} onChange={onPress}>
      <NotifyIcon state={state} size={16} />
      {LABEL}
    </ToggleButton>
    {state.kind === 'failed' ? (
      <IconHint label={ATTENTION} tip={FAILURE_TEXT[state.reason]} isWarning>
        <WarningIcon size={16} />
      </IconHint>
    ) : null}
  </div>
);

const INSTALL_STEPS = [
  { label: 'Safari の「共有」ボタンを押す', icon: <SafariShareIcon size={16} /> },
  { label: '「ホーム画面に追加」を選ぶ', icon: <AddToHomeIcon size={16} /> },
  { label: 'ホーム画面に追加した bot-2ch を開き、メニューの「通知」を押す', icon: <AppIcon size={16} /> },
] as const;

const LAST_STEP = INSTALL_STEPS.length - 1;

/** iOS / iPadOS offer Web Push only to a home-screen app: the way there, one icon per step. */
const InstallSteps = () => (
  <ol className={styles.steps} aria-label="ホーム画面に追加すると通知を受け取れます">
    {INSTALL_STEPS.map((step, index) => (
      <li key={step.label} className={styles.step}>
        <IconHint label={step.label}>{step.icon}</IconHint>
        {index < LAST_STEP ? <ChevronRightIcon /> : null}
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
        <NotifyIcon state={state} size={16} />
      </IconHint>
    );
  }
  return <ToggleView state={state} onPress={onPress} />;
};

export type Notify = { readonly state: PushState; readonly press: () => void };

/** This browser's Web Push setting (design §9): an exception to the read-only UI, like the admin board delete. */
export const useNotify = (makeDeps: () => PushDeps): Notify => {
  const [driver] = useState(() => createPushDriver(makeDeps));
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: the browser's push state exists only after hydration; the server render knows nothing of it
    driver.dispatch({ kind: 'mounted' });
    return onShown(
      document,
      () => Date.now(),
      () => driver.dispatch({ kind: 'shown' }),
    );
  }, [driver]);
  const [press] = useState(() => () => driver.dispatch({ kind: 'pressed' }));
  return useMemo(() => ({ state, press }), [state, press]);
};

/** The push requests of this site's API. */
export const useSitePushDeps = (): (() => PushDeps) => {
  const client = useApiClient();
  const [makeDeps] = useState(
    () => () =>
      browserPushDeps(readPlatform(), {
        fetchKey: async () => fetchPushKey(client),
        register: async (subscription) => registerPush(client, subscription),
        unregister: async (endpoint) => unregisterPush(client, endpoint),
      }),
  );
  return makeDeps;
};

/** Says a failure. One is on the page at a time: an open popover hides the rest of the page from a screen reader. */
const FailureStatus = ({ state }: { readonly state: PushState }) => <output className={styles.srOnly}>{state.kind === 'failed' ? FAILURE_TEXT[state.reason] : ''}</output>;

type NotifyPanelProps = Notify & Required<Pick<PopoverProps, 'triggerRef' | 'isOpen' | 'onOpenChange'>>;

/** The notification setting in a popover at `triggerRef`: the toggle, the browser's block, or the way to install the app. */
export const NotifyPanel = ({ state, press, triggerRef, isOpen, onOpenChange }: NotifyPanelProps) => (
  <>
    {/* A failure found on mount is said without opening the popover. */}
    {isOpen ? null : <FailureStatus state={state} />}
    <Popover className={styles.popover} triggerRef={triggerRef} isOpen={isOpen} onOpenChange={onOpenChange} placement="bottom end" offset={4}>
      <Dialog className={styles.dialog}>
        <Heading className={styles.heading} slot="title">
          {statusOf(state)}
        </Heading>
        <OneHintAtATime>
          <Panel state={state} onPress={press} />
        </OneHintAtATime>
        <FailureStatus state={state} />
      </Dialog>
    </Popover>
  </>
);
