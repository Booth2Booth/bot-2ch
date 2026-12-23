import { MAX_PUSH_SUBSCRIPTIONS_PER_PRINCIPAL } from '@bot-2ch/domain/limits';
import { AddToHomeIcon, AppIcon, BellBlockedIcon, BellOffIcon, BellOnIcon, ChevronRightIcon, SafariShareIcon, WarningIcon } from '@bot-2ch/ui/icons';
import { createContext, type ReactNode, type RefObject, use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Button, Dialog, DialogTrigger, Heading, Popover, ToggleButton, Tooltip, TooltipTrigger } from 'react-aria-components';
import { useApiClient } from '../../api/api-context';
import { fetchPushKey, registerPush, unregisterPush } from '../../api/client';
import { browserPushDeps } from '../browser';
import { readPlatform } from '../platform';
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
  unsynced: 'サーバーの登録を確かめられませんでした。押すとこの端末の通知を止めます（再読み込みで確かめ直します）',
};

const LABEL = '通知を受け取る';

const ATTENTION = '要確認';

/** Pressed means notifications are on; the name stays the same (WAI-ARIA toggle button). */
const pressedOf = (state: PushState): boolean => state.kind === 'on' || state.kind === 'unsubscribing' || (state.kind === 'failed' && state.from.kind === 'on');

/** While busy the button stays focusable (aria-disabled, not isDisabled); the machine itself ignores presses then. */
const busy = (state: PushState): boolean => state.kind === 'subscribing' || state.kind === 'unsubscribing';

/** A failure, or the iPhone's install steps, is something the reader has not seen yet: the bell carries a dot. */
const needsAttention = (state: PushState): boolean => state.kind === 'failed' || state.kind === 'needsInstall';

type BellLook = 'on' | 'off' | 'blocked';

const BELLS = { on: BellOnIcon, off: BellOffIcon, blocked: BellBlockedIcon } as const satisfies Record<BellLook, typeof BellOnIcon>;

/** 14 px in the header, 16 px in the popover. */
const BellIcon = ({ look, size = 14 }: { readonly look: BellLook; readonly size?: number }) => {
  const Bell = BELLS[look];
  return <Bell size={size} />;
};

const bellLook = (state: PushState): BellLook => {
  if (state.kind === 'denied') return 'blocked';
  return pressedOf(state) ? 'on' : 'off';
};

const BELL_STATE: Record<BellLook, string> = { on: 'オン', off: 'オフ', blocked: 'ブロック中' };

const bellLabel = (state: PushState): string => `通知: ${BELL_STATE[bellLook(state)]}${needsAttention(state) ? `（${ATTENTION}）` : ''}`;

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
      <Tooltip className={styles.tooltip} placement="bottom" offset={6}>
        {tip}
      </Tooltip>
    </TooltipTrigger>
  );
};

const ToggleView = ({ state, onPress }: { readonly state: PushState; readonly onPress: () => void }) => (
  <div className={styles.root} aria-busy={busy(state)}>
    <ToggleButton className={styles.toggle} isSelected={pressedOf(state)} aria-disabled={busy(state) || undefined} onChange={onPress}>
      <BellIcon look={pressedOf(state) ? 'on' : 'off'} size={16} />
      <span className={styles.srOnly}>{LABEL}</span>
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
  { label: 'ホーム画面に追加した bot-2ch を開き、このボタンを押す', icon: <AppIcon size={16} /> },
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
        <BellIcon look="blocked" size={16} />
      </IconHint>
    );
  }
  return <ToggleView state={state} onPress={onPress} />;
};

type BellMode = 'hidden' | 'toggle' | 'panel';

const HIDDEN: ReadonlySet<PushState['kind']> = new Set(['idle', 'checking', 'unsupported']);

/** Install steps, the browser's block and a failure are things to read: those open in a popover. */
const TO_READ: ReadonlySet<PushState['kind']> = new Set(['needsInstall', 'denied', 'failed']);

/** Off and on, the bell is the toggle itself; a state with something to read opens it in a popover. */
const bellMode = (state: PushState): BellMode => {
  if (HIDDEN.has(state.kind)) return 'hidden';
  return TO_READ.has(state.kind) ? 'panel' : 'toggle';
};

/** Only a bell replacing a shown one takes the focus: the first one, after the mount check, must not steal it. */
const replacesShownBell = (previous: BellMode, mode: BellMode): boolean => previous !== 'hidden' && mode !== 'hidden' && previous !== mode;

/** The bell is a different element in each mode: when the one that had focus goes, the new one takes it. */
const useFocusAcrossModes = (mode: BellMode): RefObject<HTMLButtonElement | null> => {
  const bell = useRef<HTMLButtonElement>(null);
  const previous = useRef(mode);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: imperative DOM focus, for when the bell that had it was replaced by the other mode's
    if (replacesShownBell(previous.current, mode) && document.activeElement === document.body) bell.current?.focus();
    previous.current = mode;
  }, [mode]);
  return bell;
};

type BellProps = { readonly state: PushState; readonly onPress: () => void; readonly bell: RefObject<HTMLButtonElement | null> };

const ToggleBell = ({ state, onPress, bell }: BellProps) => (
  <span className={styles.root} aria-busy={busy(state)}>
    <ToggleButton ref={bell} className={styles.bell} data-look={bellLook(state)} isSelected={pressedOf(state)} aria-disabled={busy(state) || undefined} onChange={onPress}>
      <BellIcon look={bellLook(state)} />
      <span className={styles.srOnly}>{LABEL}</span>
    </ToggleButton>
  </span>
);

const PanelBell = ({ state, onPress, bell }: BellProps) => (
  <DialogTrigger>
    <Button ref={bell} className={styles.bell} aria-label={bellLabel(state)} data-look={bellLook(state)}>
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

/** The bell's place before the browser has answered, and where it has no Web Push: the header's other icons stay put. */
const BellSlot = ({ state }: { readonly state: PushState }) => (
  <span className={styles.slot} aria-hidden="true">
    {state.kind === 'unsupported' ? null : <BellIcon look="off" />}
  </span>
);

const View = ({ state, onPress }: { readonly state: PushState; readonly onPress: () => void }) => {
  const mode = bellMode(state);
  const bell = useFocusAcrossModes(mode);
  if (mode === 'hidden') return <BellSlot state={state} />;
  // The status sits beside the bell, outside the popover: a failure found on mount is said without opening it.
  return (
    <>
      <output className={styles.srOnly}>{state.kind === 'failed' ? FAILURE_TEXT[state.reason] : ''}</output>
      {mode === 'toggle' ? <ToggleBell state={state} onPress={onPress} bell={bell} /> : <PanelBell state={state} onPress={onPress} bell={bell} />}
    </>
  );
};

/** This browser's Web Push setting (design §9): an exception to the read-only UI, like the admin board delete. */
export const NotifyToggle = ({ makeDeps }: { readonly makeDeps: () => PushDeps }) => {
  const [driver] = useState(() => createPushDriver(makeDeps));
  const state = useSyncExternalStore(driver.subscribe, driver.getState, driver.getState);
  useEffect(() => {
    // USEEFFECT_JUSTIFICATION: the browser's push state exists only after hydration; the server render draws the bell's place
    driver.dispatch({ kind: 'mounted' });
  }, [driver]);
  const [press] = useState(() => () => driver.dispatch({ kind: 'pressed' }));
  return <View state={state} onPress={press} />;
};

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
