import { useCallback } from 'react';
import { ShareIcon } from '../../../components/icon';
import { IconButton } from '../../../components/icon-button';
import { useReportLink } from '../link-notice';
import { browserLinkDeps, copyLink, threadURL } from '../share';

/** The thread's link for a reader without a URL bar, always to the clipboard. */
export const ShareButton = () => {
  const report = useReportLink();
  // Nothing is awaited before writeText: it needs the press's user activation.
  const handlePress = useCallback(async () => {
    report(await copyLink(browserLinkDeps(), threadURL(window.location)));
  }, [report]);
  return (
    <IconButton label="共有" onPress={handlePress}>
      <ShareIcon />
    </IconButton>
  );
};
