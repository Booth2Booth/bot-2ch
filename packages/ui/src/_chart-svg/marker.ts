import { symbol, symbolCircle, symbolCross, symbolDiamond, symbolSquare, symbolStar, symbolTriangle, symbolWye, type SymbolType } from 'd3-shape';

const MARKER_AREA = 48;

const triangleDown: SymbolType = {
  draw: (context, size) => {
    const y = -Math.sqrt(size / (Math.sqrt(3) * 3));
    context.moveTo(0, -y * 2);
    context.lineTo(-Math.sqrt(3) * y, y);
    context.lineTo(Math.sqrt(3) * y, y);
    context.closePath();
  },
};

const MARKERS: readonly SymbolType[] = [symbolCircle, symbolSquare, symbolTriangle, symbolDiamond, symbolCross, symbolStar, symbolWye, triangleDown];

/** The outline of a series' marker around 0,0: a shape of its own for each of the eight series. */
export const markerPath = (seriesIndex: number): string => symbol(MARKERS[seriesIndex % MARKERS.length] ?? symbolCircle, MARKER_AREA)() ?? '';
