import { describe, expect, it } from 'vitest';
import { type Corners, overlappingTexts } from './text-overlap';

const box = (left: number, top: number, width: number, height: number): Corners => [
  [left, top],
  [left + width, top],
  [left + width, top + height],
  [left, top + height],
];

const rotated = (corners: Corners, degrees: number): Corners => {
  const [cos, sin] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  const [originX, originY] = corners[0] ?? [0, 0];
  return corners.map(([x, y]) => [originX + (x - originX) * cos - (y - originY) * sin, originY + (x - originX) * sin + (y - originY) * cos] as const);
};

describe('overlappingTexts', () => {
  it('names both texts of a pair and how deep they overlap', () => {
    const texts = [
      { text: '月', corners: box(0, 0, 40, 12) },
      { text: '火', corners: box(35, 0, 40, 12) },
      { text: '水', corners: box(200, 0, 40, 12) },
    ];

    expect(overlappingTexts(texts)).toEqual([{ texts: ['月', '火'], depth: 5 }]);
  });

  it('finds a text that lies inside another', () => {
    expect(
      overlappingTexts([
        { text: '外', corners: box(0, 0, 100, 40) },
        { text: '内', corners: box(20, 10, 10, 10) },
      ]),
    ).toHaveLength(1);
  });

  it('accepts texts that only touch', () => {
    expect(
      overlappingTexts([
        { text: '上', corners: box(0, 0, 40, 12) },
        { text: '下', corners: box(0, 11, 40, 12) },
      ]),
    ).toEqual([]);
  });

  it('accepts slanted labels side by side, whose upright bounds would overlap', () => {
    expect(
      overlappingTexts([
        { text: '12/20', corners: rotated(box(0, 0, 60, 12), 45) },
        { text: '12/21', corners: rotated(box(30, 0, 60, 12), 45) },
      ]),
    ).toEqual([]);
  });

  it('finds slanted labels that lie over each other', () => {
    expect(
      overlappingTexts([
        { text: '12/20', corners: rotated(box(0, 0, 60, 12), 45) },
        { text: '12/21', corners: rotated(box(8, 0, 60, 12), 45) },
      ]),
    ).toHaveLength(1);
  });
});
