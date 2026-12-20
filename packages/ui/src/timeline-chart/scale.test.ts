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
