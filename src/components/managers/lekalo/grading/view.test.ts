import { describe, it, expect } from 'vitest';
import {
  gradePreset,
  denseGradePoints,
  orderedGradePoints,
  changeVisible,
  adjacentPoint,
  deskGrades,
  studioGrades,
  pointMovement,
} from './view';
import { cycleLayer, layerNames, layerPresets, otherHalf } from './layers';
const series = { base: 'M', sizes: ['XS', 'S', 'M', 'L', 'XL'], locked: ['XL'] };
describe('grading view', () => {
  it('walks only bound vertices in contour order after a change of base', () => {
    const vertices = ['z', 'curve', 'd', 'a', 'end'];
    const outline = vertices.map((_, x) => ({ x, y: 0 }));
    const bindings = new Map([
      ['P1', 'd'],
      ['P2', 'a'],
      ['P10', 'z'],
    ]);
    expect(orderedGradePoints({ vertices, outline, bindings })).toEqual(['P10', 'P1', 'P2']);
    expect(
      orderedGradePoints({
        vertices: [...vertices].reverse(),
        outline: [...outline].reverse(),
        bindings,
      }),
    ).toEqual(['P2', 'P1', 'P10']);
  });
  it('matches exact distances at cell borders, on coincident points and after zooming', () => {
    const points = new Map(
      Array.from(
        { length: 90 },
        (_, i) => [String(i), { x: 48 * Math.cos(i), y: 120 * Math.sin(i / 3) }] as const,
      ),
    );
    const edge = { x: -120, y: 120 };
    points.set('coincident', edge);
    points.set('same', edge);
    points.set('threshold', { x: -132, y: 120 });
    points.set('diagonal', { x: -119.5, y: 119.5 });
    for (const unit of [0.02, 0.1, 0.4, 1, 2, 100]) {
      const expected = [...points].filter(([id, p]) =>
        [...points].some(
          ([other, q]) => id !== other && Math.hypot(p.x - q.x, p.y - q.y) < 12 * unit,
        ),
      );
      expect(denseGradePoints(points, unit)).toEqual(new Set(expected.map(([id]) => id)));
    }
    expect(denseGradePoints(points, 1).has('threshold')).toBe(false);
  });
  it('keeps isolated RUL markers full size and restores curve points under magnification', () => {
    const points = new Map(
      Array.from({ length: 20 }, (_, i) => [String(i), { x: i * 4 - 40, y: 0 }] as const),
    );
    points.set('end', { x: 100, y: 0 });
    const dense = denseGradePoints(points, 1);
    expect(dense.size).toBe(20);
    expect(dense.has('end')).toBe(false);
    expect(denseGradePoints(points, 0.25).size).toBe(0);
    expect(points.size).toBe(21);
  });
  it('measures the current change from the last position on the cut in local mm', () => {
    const from = { x: 41, y: -8 };
    expect(pointMovement(from, { x: 41, y: -10 })).toEqual({ direction: 'DOWN', mm: 2 });
    expect(pointMovement(from, { x: 36, y: -8 })).toEqual({ direction: 'LEFT', mm: 5 });
    expect(pointMovement(from, { x: 38, y: -4 })).toEqual({ direction: 'MOVE', mm: 5 });
    expect(pointMovement(from, from)).toBeUndefined();
    expect(pointMovement(undefined, from)).toBeUndefined();
  });
  it('shares explicit line filters across the desk and studio without hiding the active size', () => {
    const sizes = series.sizes.filter((s) => s !== 'M');
    expect(deskGrades(sizes, undefined)).toEqual([]);
    expect(studioGrades(series.sizes, 'L', undefined)).toEqual(series.sizes);
    expect(deskGrades(sizes, null)).toEqual(sizes);
    expect(deskGrades(sizes, ['L', 'M'])).toEqual(['L']);
    expect(studioGrades(series.sizes, 'S', ['L', 'M'])).toEqual(['S', 'M', 'L']);
    expect(studioGrades(series.sizes, 'S', [])).toEqual(['S']);
    expect(studioGrades(series.sizes, 'XL', ['XL'])).toEqual(['XL']);
  });
  it('cycles every object layer independently and resolves isolation from either half', () => {
    for (const preset of Object.values(layerPresets)) {
      for (const key of layerNames) {
        const mode = preset[key];
        expect(cycleLayer(cycleLayer(cycleLayer(mode)))).toBe(mode);
        expect(cycleLayer(mode)).not.toBe(mode);
      }
    }
    const links = [{ a: 'left', b: 'right' }];
    expect(otherHalf(links, 'right')).toBe('left');
    expect(otherHalf(links, 'left')).toBe('right');
    expect(otherHalf(links, 'front')).toBeUndefined();
  });
  it('only changes visibility, includes the active size and keeps the original size order', () => {
    expect(gradePreset(series, 'S', 'ends')).toEqual(['XS', 'S', 'XL']);
    expect(gradePreset(series, 'XS', 'near')).toEqual(['XS', 'S']);
    expect(gradePreset(series, 'S', 'base + active')).toEqual(['S', 'M']);
    expect(gradePreset(series, 'M', 'solo')).toEqual(['M']);
    expect(gradePreset(series, 'S', 'all')).toEqual(series.sizes);
    const view = { active: 'L', visible: series.sizes };
    expect(() => changeVisible(view, 'L', false)).toThrow(/active/);
    expect(changeVisible(view, 'XL', false)).not.toContain('XL');
    expect(view.visible).toContain('XL');
    expect(series.locked).toEqual(['XL']);
  });
  it('wraps in contour order and recovers after an undo removes the selected point', () => {
    const points = ['P3', 'P2', 'P1'];
    expect(adjacentPoint(points, 'P3', -1)).toBe('P1');
    expect(adjacentPoint(points, 'P1', 1)).toBe('P3');
    expect(adjacentPoint(points, 'P4', 1)).toBe('P3');
    expect(adjacentPoint([], 'P4', 1)).toBeUndefined();
  });
});
