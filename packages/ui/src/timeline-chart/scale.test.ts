// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { timelineModel, timelineTable } from './scale';

const T0 = Date.UTC(2026, 11, 20, 0, 0, 0);
const HOUR = 3_600_000;
const BROKEN = /NaN|undefined|Infinity/;

describe('timelineModel', () => {
  it('puts each lane on its own row and each span inside the plot', () => {
    const model = timelineModel({
      timeZone: 'Asia/Tokyo',
      lanes: [
        { name: 'a', spans: [{ start: T0, end: T0 + HOUR }] },
        { name: 'b', spans: [{ start: T0 + HOUR, end: T0 + 3 * HOUR, label: 'x' }] },
      ],
    });
    expect(model.lanes.map((lane) => lane.spans.length)).toEqual([1, 1]);
    expect(model.lanes[1]?.y).toBeGreaterThan(model.lanes[0]?.y ?? 0);
    const [first, second] = model.lanes.flatMap((lane) => lane.spans);
    expect((first?.x ?? 0) + (first?.width ?? 0)).toBeLessThanOrEqual(second?.x ?? 0);
    expect(second?.width).toBeGreaterThan(first?.width ?? 0);
  });

  it('renders a single span of zero length visibly and without NaN', () => {
    const model = timelineModel({ timeZone: 'Asia/Tokyo', lanes: [{ name: 'a', spans: [{ start: T0, end: T0 }] }] });
    expect(JSON.stringify(model)).not.toMatch(BROKEN);
    expect(model.lanes[0]?.spans[0]?.width).toBeGreaterThan(0);
  });

  it('renders a lane with no spans', () => {
    expect(JSON.stringify(timelineModel({ timeZone: 'Asia/Tokyo', lanes: [{ name: 'a', spans: [] }] }))).not.toMatch(BROKEN);
  });
});

describe('lane names and axis', () => {
  it('cuts a long lane name at the end and keeps the full text', () => {
    const full = 'とても長いレーンの名前が入ります本当に長いです';
    const [lane] = timelineModel({ timeZone: 'Asia/Tokyo', lanes: [{ name: full, spans: [] }] }).lanes;
    expect(lane?.name.startsWith(full.slice(0, 3))).toBe(true);
    expect(lane?.name.endsWith('…')).toBe(true);
    expect(lane?.fullName).toBe(full);
  });

  it('draws no x axis without spans', () => {
    expect(timelineModel({ timeZone: 'Asia/Tokyo', lanes: [{ name: 'a', spans: [] }] }).xTicks).toEqual([]);
  });
});

describe('timelineTable', () => {
  it('lists lane, start, end and label', () => {
    expect(
      timelineTable({
        timeZone: 'Asia/Tokyo',
        lanes: [
          {
            name: 'a',
            spans: [
              { start: T0, end: T0 + HOUR, label: 'x' },
              { start: T0, end: T0 + HOUR },
            ],
          },
        ],
      }),
    ).toEqual({
      columns: ['レーン', '開始', '終了', '内容'],
      rows: [
        ['a', '2026-12-20 09:00', '2026-12-20 10:00', 'x'],
        ['a', '2026-12-20 09:00', '2026-12-20 10:00', ''],
      ],
    });
  });
});

describe('timelineModel x label angle', () => {
  const H = 3_600_000;
  const lanes = [{ name: 'a', spans: [{ start: Date.UTC(2026, 11, 18), end: Date.UTC(2026, 11, 21) }] }];

  it('keeps the flat layout by default', () => {
    const flat = timelineModel({ timeZone: 'Asia/Tokyo', lanes: [{ name: 'a', spans: [{ start: 0, end: 6 * H }] }] });
    expect(flat.xLabelAngle).toBe(0);
    expect(flat.layout.height).toBe(8 + 32 + 24);
  });

  it('rotates as asked and grows the height below the axis', () => {
    const flat = timelineModel({ timeZone: 'Asia/Tokyo', lanes, xLabelAngle: 0 });
    const turned = timelineModel({ timeZone: 'Asia/Tokyo', lanes, xLabelAngle: 60 });
    expect(turned.xLabelAngle).toBe(60);
    expect(turned.layout.height).toBeGreaterThan(flat.layout.height);
    expect(turned.layout.axisY).toBe(flat.layout.axisY);
    const radians = (60 * Math.PI) / 180;
    expect(turned.xTicks.every((tick) => tick.x - tick.label.length * 7 * Math.cos(radians) >= 0 && turned.xLabelY + tick.label.length * 7 * Math.sin(radians) <= turned.layout.height)).toBe(true);
  });

  it.each([30, 45, 60, 90] as const)('never shifts the lanes at %s° because the 80-unit lane column exceeds the longest overhang', (angle) => {
    const model = timelineModel({
      timeZone: 'Asia/Tokyo',
      lanes: [{ name: 'a', spans: [{ start: Date.UTC(2026, 11, 17, 15), end: Date.UTC(2026, 11, 17, 15) + 3 * 86_400_000 }] }],
      xLabelAngle: angle,
    });
    expect(Math.min(...model.lanes.flatMap((lane) => lane.spans.map((span) => span.x)))).toBeCloseTo(80, 5);
  });
});
