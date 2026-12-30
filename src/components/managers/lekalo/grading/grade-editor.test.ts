import { describe, expect, it } from 'vitest';
import { dist } from 'lib/grade-map/geom';
import {
  gradeDrag,
  gradeFrame,
  stackPoint,
  stackProtects,
  stackSpanAt,
  stackSvg,
  straightSpan,
  unstacked,
  type StackSource,
} from './stack';
import { gradeNumber, gradeReference, gradeTargets, gradeValue, proposeGrade } from './rules';

const series = { base: 'M', sizes: ['XS', 'S', 'M', 'L', 'XL'], locked: [] };
const values = new Map(
  series.sizes.map((size, i) => [size, { x: (i - 2) * 12, y: (i - 2) * 0.25 }]),
);

describe('point rules in local mm', () => {
  it('distinguishes unfinished input, zero and negative fractional values', () => {
    for (const text of ['', ' ', '-', '1.', '1,', '1..2', 'Infinity', '0x1', 'e'])
      expect(gradeNumber(text)).toBeUndefined();
    expect(gradeNumber(' 0 ')).toBe(0);
    expect(gradeNumber('−0,5')).toBe(-0.5);
    expect(gradeNumber('+.25')).toBe(0.25);
  });
  it('holds XL during a local edit and recalculates its interval', () => {
    const { next, targets } = proposeGrade(series, values, {
      size: 'L',
      mode: 'base',
      scope: 'only',
      value: { x: 18 },
    });
    expect(targets).toEqual(['L']);
    expect(next.get('XL')).toBe(values.get('XL'));
    expect(gradeValue(series, next, 'XL', 'step')).toEqual({ x: 6, y: 0.25 });
    expect(next.get('L')).toEqual({ x: 18, y: 0.25 });
    expect(values.get('L')?.x).toBe(12);
  });
  it('preserves outward intervals on either side of the base', () => {
    const l = proposeGrade(series, values, {
      size: 'L',
      mode: 'step',
      scope: 'outward',
      value: { x: 18 },
    });
    const s = proposeGrade(series, l.next, {
      size: 'S',
      mode: 'base',
      scope: 'outward',
      value: { x: -15 },
    });
    expect(series.sizes.map((t) => s.next.get(t)?.x)).toEqual([-27, -15, 0, 18, 30]);
    expect(gradeReference(series, 'XS', 'step')).toBe('S');
    expect(gradeReference(series, 'S', 'step')).toBe('M');
    expect(gradeTargets(series, 'S', 'outward')).toEqual(['S', 'XS']);
    expect(gradeValue(series, s.next, 'XS', 'step')?.x).toBe(-12);
    expect(gradeValue(series, s.next, 'XL', 'step')?.x).toBe(12);
  });
  it('interprets an edit of a non-adjacent step against its inward neighbour', () => {
    const next = proposeGrade(series, values, {
      size: 'XS',
      mode: 'step',
      scope: 'only',
      value: { x: -7.5 },
    });
    expect(next.next.get('XS')?.x).toBe(-19.5);
  });
  it('rejects locked, missing and nonfinite changes before changing any size', () => {
    const edit = { size: 'L', mode: 'base', scope: 'outward', value: { x: 18 } } as const;
    expect(() => proposeGrade({ ...series, locked: ['XL'] }, values, edit)).toThrow(/XL/);
    expect(() => proposeGrade(series, values, { ...edit, size: 'M' })).toThrow(/base/);
    const broken = new Map(values);
    broken.delete('L');
    expect(gradeValue(series, broken, 'XL', 'step')).toBeUndefined();
    expect(() => proposeGrade(series, broken, { ...edit, size: 'XL', mode: 'step' })).toThrow(
      /reference/,
    );
    expect(() => proposeGrade(series, broken, edit)).toThrow(/L/);
    expect(() => proposeGrade(series, values, { ...edit, value: { y: NaN } })).toThrow(/finite/);
    expect(values.get('XL')?.x).toBe(24);
  });
});

function source(x: number, y: number, dx: number, dy: number): StackSource {
  const first = { x, y },
    second = { x: x + dx, y: y + dy };
  return {
    outline: [first, second, { x: x + 12, y: y + 9 }],
    anchors: new Map([
      ['A', first],
      ['B', second],
    ]),
  };
}
describe('temporary Stack and Lens', () => {
  const base = source(4, 5, 3, 0),
    other = source(7, 1, 0, 5);
  const dir = { kind: 'direction', anchor: 'A', second: 'B' } as const;
  it('distinguishes a straight contour span from the direction of a chord', () => {
    const segment = { ...dir, kind: 'segment' } as const;
    const [a, b, c] = other.outline;
    const straight = { ...other, outline: [a, { x: 7, y: 3 }, b, c] };
    const bent = { ...other, outline: [a, { x: 7.1, y: 3 }, b, c] };
    expect(gradeFrame(segment, base, straight)).toEqual(gradeFrame(dir, base, other));
    expect(
      gradeFrame(segment, base, { ...straight, outline: [...straight.outline].reverse() }),
    ).toBeDefined();
    expect(gradeFrame(segment, base, bent)).toBeUndefined();
    expect(gradeFrame(dir, base, bent)).toBeDefined();
    expect(stackProtects(segment, 'B')).toBe(true);
  });
  it('keeps Stack on a different edge and protects both windings across the closing edge', () => {
    const [a, b, c] = other.outline;
    const straight = { ...other, outline: [{ x: 7, y: 3 }, b, c, a] };
    for (const [from, to] of [
      ['A', 'B'],
      ['B', 'A'],
    ]) {
      expect(straightSpan(straight, from, to, 0)).toBe(false);
      expect(straightSpan(straight, from, to, 3)).toBe(false);
      expect(straightSpan(straight, from, to, 1)).toBe(true);
      expect(straightSpan(straight, from, to, 2)).toBe(true);
    }
  });
  it('uses the selected coordinate only', () => {
    for (const [kind, x, y] of [
      ['x', 4, 1],
      ['y', 7, 5],
      ['xy', 4, 5],
    ] as const) {
      expect(stackPoint(gradeFrame({ kind, anchor: 'A' }, base, other)!, other.outline[0])).toEqual(
        { x, y },
      );
    }
    expect(gradeFrame(undefined, base, other)).toEqual(unstacked);
  });
  it('picks the tapped straight edge across intermediate vertices, never its curved counterpart', () => {
    const [a, b, c] = other.outline;
    const straight = { ...other, outline: [{ x: 7, y: 3 }, b, c, a] };
    const hit = { index: 3, at: { x: 7, y: 2 } };
    expect(stackSpanAt(straight, hit, '')).toEqual({ kind: 'segment', anchor: 'A', second: 'B' });
    expect(stackSpanAt(straight, hit, 'B')).toEqual({ kind: 'segment', anchor: 'B', second: 'A' });
    expect(stackSpanAt(straight, { index: 0, at: b }, '')?.anchor).toBe('B');
    expect(stackSpanAt(straight, { index: 1, at: c }, '')).toBeUndefined();
    expect(
      stackSpanAt({ ...straight, outline: [{ x: 8, y: 3 }, b, c, a] }, hit, ''),
    ).toBeUndefined();
    expect(
      stackSpanAt({ ...straight, anchors: new Map([...straight.anchors, ['C', a]]) }, hit, ''),
    ).toBeUndefined();
  });
  it('aligns piece bounds in the positive-Y-up coordinate frame', () => {
    for (const kind of ['left', 'right', 'center', 'bottom', 'top'] as const) {
      const { x, y } = gradeFrame({ kind }, base, other)!;
      expect(x).toBe(['top', 'bottom'].includes(kind) ? 0 : -3);
      expect(y).toBe(['left', 'right'].includes(kind) ? 0 : 4);
    }
    expect(stackSvg(gradeFrame({ kind: 'center' }, base, other)!)).toBe('matrix(1 0 0 1 -3 -4)');
  });
  it('matches direction without rescaling and protects both anchors', () => {
    const frame = gradeFrame(dir, base, other)!;
    const [a, b] = other.outline.map((p) => stackPoint(frame, p));
    expect(a.x).toBeCloseTo(4);
    expect(a.y).toBeCloseTo(5);
    expect(b.x).toBeCloseTo(9);
    expect(b.y).toBeCloseTo(5);
    expect(dist(a, b)).toBeCloseTo(5);
    expect(stackProtects(dir, 'A')).toBe(true);
    expect(stackProtects(dir, 'B')).toBe(true);
    expect(stackProtects(dir, 'C')).toBe(false);
  });
  it('refuses missing and coincident correspondences', () => {
    expect(gradeFrame(dir, base, source(0, 0, 0, 0))).toBeUndefined();
    expect(gradeFrame(dir, base, { ...other, anchors: new Map() })).toBeUndefined();
  });
  it('returns the same mm in a rotated frame through the canvas and lens', () => {
    const frame = gradeFrame(dir, base, other)!;
    for (const mag of [1, 2, 4, 8]) {
      const { x, y } = gradeDrag(frame, { x: 3 * mag, y: 0 }, mag);
      expect(x).toBeCloseTo(0);
      expect(y).toBeCloseTo(3);
    }
  });
});
