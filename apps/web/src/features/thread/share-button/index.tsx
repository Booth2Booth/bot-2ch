import { useCallback } from 'react';
import { Button } from 'react-aria-components';
import { ShareIcon } from '../../../components/icon';
import { useReportLink } from '../link-notice';
import { linkDepsOf, shareLink, threadURL } from '../share';
import * as styles from './styles.css';

/** The thread's link for a reader without a URL bar: the share sheet on a touch screen, the clipboard otherwise. */
export const ShareButton = ({ title }: { readonly title: string }) => {
  const report = useReportLink();
  // Nothing is awaited before share / writeText: both need the press's user activation.
  const handlePress = useCallback(async () => {
    report(await shareLink(linkDepsOf(navigator, window), { title, url: threadURL(window.location) }));
  }, [report, title]);
  return (
    <Button className={styles.root} onPress={handlePress}>
      <ShareIcon />
      共有
    </Button>
  );
};
