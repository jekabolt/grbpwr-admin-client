import { pathOf } from 'lib/grade-map/geom';
import { it, expect } from 'vitest';
import { uniqueStation } from './guide-station';

it('counts two segments meeting at one station only once', () => {
  const path = pathOf(
    [
      { x: 0, y: 0 },
      { x: 0, y: 80 },
      { x: 0, y: 140 },
    ],
    false,
  )!;
  expect(uniqueStation(path, { x: 20, y: 80 })).toEqual({ s: 80, d: 20 });
});

it('rejects equal perpendiculars to different stations, in either direction', () => {
  const points = [
    { x: 0, y: 0 },
    { x: 0, y: 80 },
    { x: 40, y: 80 },
    { x: 40, y: 0 },
  ];
  for (const order of [points, [...points].reverse()]) {
    const path = pathOf(order, false)!;
    expect(() => uniqueStation(path, { x: 20, y: 35 })).toThrow(/equally close/);
    expect(uniqueStation(path, { x: 19, y: 35 }).d).toBeCloseTo(19, 8);
  }
});
