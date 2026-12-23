import type { BoardSlug } from '@bot-2ch/domain/model';
import { useRouter } from '@tanstack/react-router';
import { type RefObject, useCallback, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import { Button } from 'react-aria-components';
import { BackIcon, LatestIcon, TopIcon } from '../../../components/icon';
import { isStandalone } from '../../pwa/standalone';
import { useViewPolicy } from '../../share/view-policy';
import { farDown } from './far-down';
import * as styles from './styles.css';

const hiddenOnServer = (): boolean => false;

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
    <Button ref={own} className={styles.button} onPress={onPress} aria-label="先頭へ">
      <TopIcon />
    </Button>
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
      <Button ref={latest} className={styles.button} onPress={onLatest} isPending={awaitingLatest} aria-label="最新へ">
        <LatestIcon />
      </Button>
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
      <Button className={styles.button} onPress={goBack} aria-label="戻る">
        <BackIcon />
      </Button>
    </div>
  );
};

/** 戻る, only in the installed app, which has no browser buttons; the server render never has it. */
export const BackButton = ({ board }: { readonly board: BoardSlug }) => {
  const { backButton } = useViewPolicy();
  const isInstalled = useSyncExternalStore(subscribeNever, isStandalone, hiddenOnServer);
  return backButton && isInstalled ? <InstalledBackButton board={board} /> : null;
};
