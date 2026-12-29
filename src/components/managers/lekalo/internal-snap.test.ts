import { describe, it, expect } from 'vitest';
import {
  alignKnots,
  insetPath,
  snapAt,
  snapMove,
  nearestRail,
  type SnapScene,
} from './internal-snap';
const rail = {
  points: [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
  ],
  label: 'Stitch line',
  insideSign: 1,
};
const cut = {
  ...rail,
  label: 'Cut edge',
  points: [
    { x: 0, y: -10 },
    { x: 120, y: -10 },
  ],
};
const scene: SnapScene = {
  rails: [rail, cut],
  spots: [
    { at: { x: 60, y: 0 }, label: 'Midpoint' },
    { at: { x: 80, y: 0 }, label: 'Notch' },
  ],
};
describe('Placement on the pattern', () => {
  it('chooses corners and notches on a rail while keeping both seam and cut reachable', () => {
    expect(snapAt(scene, { x: 61, y: 0 }, 8)?.label).toBe('Midpoint');
    expect(snapAt(scene, { x: 79, y: 0 }, 8)?.label).toBe('Notch');
    expect(snapAt(scene, { x: 80, y: -10 }, 12)?.label).toBe('Cut edge');
    expect(nearestRail(scene.rails, { x: 82, y: -2 }, 8)).toBe(rail);
    expect(snapAt(scene, { x: 30, y: 10 }, 8)).toBeUndefined();
  });
  it('holds a square line right up to a seam and finds intersections', () => {
    expect(snapAt(scene, { x: 32, y: 0.1 }, 8, { x: 30, y: 80 })?.at).toEqual({ x: 30, y: 0 });
    expect(snapAt(scene, { x: 30, y: 27 }, 8, { x: 10, y: 30 })?.at).toEqual({ x: 30, y: 30 });
    const crossing = {
      points: [
        { x: 15, y: 25 },
        { x: 15, y: -25 },
      ],
      label: 'Guide',
    };
    expect(snapAt({ ...scene, rails: [...scene.rails, crossing] }, { x: 16, y: 0 }, 8)?.at).toEqual(
      { x: 15, y: 0 },
    );
  });
  it('moves a line rigidly without attracting its own marks or returning to its start', () => {
    const q = { x: 22, y: 12 };
    const marks = { ...scene, spots: [{ at: { x: 22, y: 1 }, label: 'Mark', id: 'child' }] };
    expect(snapMove(marks, [q], { x: 0, y: -11 }, 6, new Set(['child'])).delta).toEqual({
      x: 0,
      y: -12,
    });
    expect(snapMove(scene, [{ x: 22, y: 0 }], { x: 0, y: 1 }, 6, new Set()).delta.y).toBe(1);
  });
  it('offsets on the material side, preserving direction and allowing a side change', () => {
    expect(insetPath(rail, 7)?.[0]).toEqual({ x: 0, y: 7 });
    expect(
      insetPath({ ...rail, insideSign: -1, points: [...rail.points].reverse() }, 7)?.[0],
    ).toEqual({ x: 120, y: 7 });
    expect(insetPath(rail, 7, true)?.[0]).toEqual({ x: 0, y: -7 });
    expect(insetPath(rail, 0)).toBeUndefined();
  });
});

it('aligns the last side of a pocket to its start and respects an actual notch', () => {
  const knots = [
    { x: 10, y: 110 },
    { x: 10, y: 10 },
    { x: 150, y: 10 },
  ];
  const point = { x: 152, y: 111 };
  const hit = snapAt({ rails: [], spots: [] }, point, 6, knots.at(-1));
  expect(alignKnots(knots, point, 6, hit)?.at).toEqual({ x: 150, y: 110 });
  const notch = { label: 'Notch', at: { x: 153, y: 109 }, distance: 2 };
  expect(alignKnots(knots, point, 6, notch)).toBe(notch);
});
