/** Who a read answers. A bot, and whoever cannot be told, gets masked attachments without their contents. */
export type Reader = 'human' | 'bot';

export type ReaderSigns = {
  /** The Access token names a person, not a service token. */
  readonly hasEmail: boolean;
  /** Sec-Fetch-Site and Sec-Fetch-Mode: browsers set them, no page script can, and curl sends neither. */
  readonly site?: string;
  readonly mode?: string;
};

/** On a machine with WARP even curl carries a person's token, so the read must look like a browser's too. */
export const readerOf = ({ hasEmail, site, mode }: ReaderSigns): Reader => {
  if (!hasEmail) return 'bot';
  return site === 'same-origin' || site === 'none' || mode === 'navigate' ? 'human' : 'bot';
};
