import { Resvg } from '@cf-wasm/resvg/workerd';
import { satori } from '@cf-wasm/satori/workerd';
import type { CardFont } from '../services/og-image';
import type { CardNode } from '../services/og-image/card';
import { OG_IMAGE_HEIGHT, OG_IMAGE_WIDTH } from '../services/og-image/size';

// The only module that loads the WASM (2.5 MB + 1.2 MB). Import it lazily: Node cannot evaluate the workerd builds.

/** satori's default loader asks a CDN for the glyphs the fonts lack; this one never leaves the Worker. */
const noAdditionalAsset = async (): Promise<[]> => [];

const toSVG = async (card: CardNode, fonts: readonly CardFont[]): Promise<string> =>
  satori(card, {
    width: OG_IMAGE_WIDTH,
    height: OG_IMAGE_HEIGHT,
    fonts: fonts.map(({ name, data }) => ({ name, data, weight: 700, style: 'normal' })),
    loadAdditionalAsset: noAdditionalAsset,
  });

/** WASM memory outlives the request, so both objects are freed. satori draws text as paths: resvg needs no font. */
const toPNG = async (svg: string): Promise<Uint8Array<ArrayBuffer>> => {
  const resvg = await Resvg.async(svg, { font: { loadSystemFonts: false } });
  try {
    const image = resvg.render();
    try {
      return new Uint8Array(image.asPng());
    } finally {
      image.free();
    }
  } finally {
    resvg.free();
  }
};

export const drawCard = async (card: CardNode, fonts: readonly CardFont[]): Promise<Uint8Array<ArrayBuffer>> => toPNG(await toSVG(card, fonts));
