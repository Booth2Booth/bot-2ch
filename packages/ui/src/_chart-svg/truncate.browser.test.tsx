import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import { page } from 'vitest/browser';
import { rowPlot } from './row-plot';
import { RowPlotFrame } from './row-plot-frame';
import { textsOutside } from '../_test/svg-overflow';
import '../_test/styles.css';

const CHARACTERS = Array.from('&℃№Ⅳ★☆Ш①→←↔—…※Ω©½æœÓŴΜМшщюжмφω≤≥±×∑√■●▲◆─♪✓⟶‰Ⅷ😀🚀✨⭐✅❤☀−°§†′¥Д™〰〽㊗㊙あM8');

const draw = async (labels: readonly string[]): Promise<Element> => {
  await render(
    <RowPlotFrame title="行" model={rowPlot({ labels, values: [0, 10] })}>
      <g />
    </RowPlotFrame>,
  );
  return page.getByRole('img', { name: '行' }).element();
};

describe('names drawn in a row plot', () => {
  it('keeps 40 copies of each symbol inside the viewBox', async () => {
    const svg = await draw(CHARACTERS.map((character) => character.repeat(40)));
    expect(textsOutside(svg)).toEqual([]);
  });

  it.each([
    '気温 ℃ 平均の変化量',
    'A→B→C→D の遷移',
    '★★★★★ レビュー',
    'R&D & QA & Ops',
    'R&D&QA&Ops&HR&PR&IT',
    '℃℃ 気温の平均',
    '①②③④⑤⑥⑦⑧の手順',
    'ШИРОКАЯ ЩУКА И МЫШЬ',
    'ΜΕΓΆΛΗ ΦΩΤΟΓΡΑΦΊΑ',
    '🎉🚀✨ リリース記念',
    '❤️⚠️✔️ チェック項目',
    '— — — — — — — — — —',
  ])('keeps %s inside the viewBox', async (name) => {
    const svg = await draw([name]);
    expect(textsOutside(svg)).toEqual([]);
  });
});
