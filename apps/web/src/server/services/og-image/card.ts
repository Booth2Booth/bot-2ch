import { SITE_NAME } from '../../../config/site-name';
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH } from './size';

// The title card (docs/superpowers/plans/2026-12-23-share-og-image.md) as satori's element tree.

export type CardContent = { readonly title: string; readonly board: string; readonly postCount: number };

type CardStyle = Readonly<Record<string, string | number>>;

export type CardNode = { readonly type: 'div'; readonly props: { readonly style: CardStyle; readonly children: string | CardNode[] } };

// packages/ui preset tokens as sRGB (satori does not read oklch): bg.canvas, text.primary, accent.base, border.default.
const COLORS = { canvas: '#121212', text: '#eeeff2', accent: '#3996ff', border: '#696969' } as const;

const ELLIPSIS = '…';

const div = (style: CardStyle, children: string | CardNode[]): CardNode => ({ type: 'div', props: { style, children } });

const boardText = ({ board }: CardContent): string => `/${board}/`;
const countText = ({ postCount }: CardContent): string => `${postCount} レス`;

/** Every character the card may draw, so its fonts can be picked; a clamped title ends in an ellipsis. */
export const cardText = (content: CardContent): string => [SITE_NAME, content.title, boardText(content), countText(content), ELLIPSIS].join('');

const footer = (content: CardContent): CardNode =>
  div({ display: 'flex', justifyContent: 'space-between', fontSize: 36, borderTop: `2px solid ${COLORS.border}`, paddingTop: 28 }, [
    div({ display: 'flex' }, boardText(content)),
    div({ display: 'flex' }, countText(content)),
  ]);

export const cardOf = (content: CardContent, families: readonly string[]): CardNode =>
  div(
    {
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      boxSizing: 'border-box',
      width: OG_IMAGE_WIDTH,
      height: OG_IMAGE_HEIGHT,
      padding: 64,
      background: COLORS.canvas,
      color: COLORS.text,
      fontFamily: families.join(', '),
    },
    [
      div({ display: 'flex', fontSize: 36, color: COLORS.accent }, SITE_NAME),
      div({ display: 'block', fontSize: 72, lineHeight: 1.3, lineClamp: 4, wordBreak: 'break-word', overflow: 'hidden' }, content.title),
      footer(content),
    ],
  );
