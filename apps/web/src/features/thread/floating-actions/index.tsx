import type { BoardSlug } from '@bot-2ch/domain/model';
import { useRouter } from '@tanstack/react-router';
import { type ReactNode, type Ref, type RefObject, useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { Button } from 'react-aria-components';
import { BackIcon, LatestIcon, TopIcon } from '@bot-2ch/ui/icons';
import { Tooltip } from '@bot-2ch/ui/tooltip';
import { isStandalone } from '../../pwa/standalone';
import { useViewPolicy } from '../../share/view-policy';
import { farDown } from './far-down';
import * as styles from './styles.css';

const hiddenOnServer = (): boolean => false;

type FloatingButtonProps = {
  /** The accessible name, said again in the tooltip on hover and keyboard focus. */
  readonly label: string;
  /** The side towards the middle of the page: the button sits at the edge. */
  readonly tooltipSide: 'left' | 'right';
  readonly onPress: () => void;
  readonly isPending?: boolean;
  readonly ref?: Ref<HTMLButtonElement>;
  readonly children: ReactNode;
};

const FloatingButton = ({ label, tooltipSide, onPress, isPending = false, ref, children }: FloatingButtonProps) => (
  <Tooltip content={label} placement={tooltipSide}>
    <Button ref={ref} className={styles.button} onPress={onPress} isPending={isPending} aria-label={label}>
      {children}
    </Button>
  </Tooltip>
);

type TopProps = { readonly onPress: () => void; readonly latest: RefObject<HTMLButtonElement | null> };

/** Leaves when the reader is back near the top; focus still on it moves to 最新へ instead of falling to the body. */
const TopButton = ({ onPress, latest }: TopProps) => {
  const own = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    // USEEFFECT_JUSTIFICATION: imperative DOM focus; the cleanup runs just before the button leaves the document
    const button = own.current;
    const next = latest;
    return () => {
      if (button !== null && document.activeElement === button) next.current?.focus({ preventScroll: true });
    };
  }, [latest]);
  return (
    <FloatingButton ref={own} label="先頭へ" tooltipSide="left" onPress={onPress}>
      <TopIcon size={16} />
    </FloatingButton>
  );
};

type Props = {
  readonly awaitingLatest: boolean;
  readonly onLatest: () => void;
  readonly onTop: () => void;
};

/** 先頭へ (once the page is scrolled down past 200 px) over 最新へ. Before the posts in the tab order, drawn in the corner. */
export const FloatingActions = ({ awaitingLatest, onLatest, onTop }: Props) => {
  const isFarDown = useSyncExternalStore(farDown.subscribe, farDown.getSnapshot, hiddenOnServer);
  const latest = useRef<HTMLButtonElement>(null);
  return (
    <div className={styles.stack}>
      {isFarDown ? <TopButton onPress={onTop} latest={latest} /> : null}
      <FloatingButton ref={latest} label="最新へ" tooltipSide="left" onPress={onLatest} isPending={awaitingLatest}>
        <LatestIcon size={16} />
      </FloatingButton>
    </div>
  );
};

/** The display mode is fixed for the life of a page. */
const subscribeNever = () => () => undefined;

/** A link to a fragment (`[x](#res-2)` in a post) makes an entry the router knows nothing of: it reads it as the first. */
const isFragmentEntry = (): boolean => window.history.state === null;

const InstalledBackButton = ({ board }: { readonly board: BoardSlug }) => {
  // Read only on a press: a thread view drawn without a router (its tests) has none.
  const router = useRouter({ warn: false });
  const goBack = useCallback(() => {
    if (router.history.canGoBack() || isFragmentEntry()) router.history.back();
    // Opened on the thread (a notification, a link): its board takes the thread's place in the history.
    else void router.navigate({ to: '/$board', params: { board }, replace: true });
  }, [router, board]);
  return (
    <div className={styles.back}>
      <FloatingButton label="戻る" tooltipSide="right" onPress={goBack}>
        <BackIcon size={16} />
      </FloatingButton>
    </div>
  );
};

/** 戻る, only in the installed app, which has no browser buttons; the server render never has it. */
export const BackButton = ({ board }: { readonly board: BoardSlug }) => {
  const { backButton } = useViewPolicy();
  const isInstalled = useSyncExternalStore(subscribeNever, isStandalone, hiddenOnServer);
  return backButton && isInstalled ? <InstalledBackButton board={board} /> : null;
};
