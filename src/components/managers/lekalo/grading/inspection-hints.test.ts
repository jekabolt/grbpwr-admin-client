import { expect, it } from 'vitest';
import { inspectionHints, correspondingRuns, notchStrokeHints } from './inspection-hints';

const p = (x: number, y: number) => ({ x, y });
const cut = [p(0, 0), p(99, 0), p(99, 120), p(0, 120)];
const other = [p(101, 123), p(101, 0), p(0, 0), p(0, 123)];
const notch = (x: number, y: number) => ({ at: p(x, y), seg: [p(x, y), p(x - 5, y)] });
const a = { cut, features: { notches: [notch(99, 75)] } };
const b = { cut: other, features: { notches: [notch(101, 73)] } };

it('pairs a shifted start and reversed winding from the corresponding corner', () => {
  const runs = correspondingRuns(cut, other)!;
  expect(runs).toHaveLength(4);
  expect(runs[1]).toEqual([
    [p(99, 0), p(99, 120)],
    [p(101, 0), p(101, 123)],
  ]);
  const hints = inspectionHints([a, b], [[], []], '');
  const arcs = hints.map((h) => h.boundaries.find((l) => l.target)!);
  expect(arcs[0].points).toEqual([p(99, 120), p(99, 75)]);
  expect(arcs[1].points).toEqual([p(101, 123), p(101, 73)]);
  expect(arcs[0].peer?.mm).toBe(50);
  expect(arcs[1].peer?.mm).toBe(45);
});

it('compares only the two chosen arcs on corresponding runs, without changing automatic hints', () => {
  const second = {
    cut: other,
    features: { notches: [notch(101, 50), notch(101, 75), notch(0, 40)] },
  };
  const arcs = (choice?: [number, number]) =>
    inspectionHints([a, second], [[], []], '', choice).flatMap((h) =>
      h.boundaries.filter((l) => l.target && l.peer).map((l) => l.peer!.mm),
    );
  expect(arcs()).toEqual([]);
  expect(arcs([0, 1])).toEqual([48, 45]);
  expect(arcs([0, 0])).toEqual([73, 45]);
  expect(arcs([0, 2])).toEqual([]);
  expect(arcs()).toEqual([]);
});

it('never pairs ambiguous marks, endpoint marks, incomplete groups or missing partners', () => {
  for (const notches of [
    [],
    [notch(101, 0)],
    [notch(101, 50), notch(101, 75)],
    [{ ...notch(101, 50), authoredGroup: {} }],
  ]) {
    const hints = inspectionHints([a, { cut: other, features: { notches } }], [[], []], '');
    expect(hints.flatMap((h) => h.boundaries).some((l) => l.target && l.peer)).toBe(false);
    expect(hints[0].boundaries.filter((l) => l.target)).toHaveLength(1);
    expect(hints[1].boundaries.filter((l) => l.target)).toHaveLength(notches.length === 2 ? 2 : 0);
  }
});

function grouped(x: number, y: number, shape: 'double' | 'triple' | 'v', groupId = 'arm') {
  return (shape === 'triple' ? [-3, 0, 3] : [-1.5, 1.5]).map((offset, index) => {
    const mark = notch(x, y + offset);
    if (shape === 'v') mark.seg[1] = p(x - 5, y);
    return { ...mark, authoredGroup: { index, groupId, shape } };
  });
}

it('measures a stroke on the real cut even when the displayed mark is enlarged', () => {
  const marks = [notch(99, 75), notch(99, 60)];
  const glyphs = marks.map(({ at }) => ({
    label: 'Notch',
    lengthMm: 5,
    points: [at, p(81, at.y)],
  }));
  const hints = notchStrokeHints(cut, marks, glyphs);
  expect(hints.map((h) => h.points)).toEqual([
    [p(99, 120), p(99, 75)],
    [p(99, 120), p(99, 60)],
  ]);
  expect(hints[1].target).toEqual(glyphs[1].points);
  expect(hints[1].stroke).toEqual({ label: 'Notch', lengthMm: 5 });
  expect(notchStrokeHints(cut, marks, glyphs, true)[0].stroke?.label).toBe('Previous notch');
  expect(notchStrokeHints(undefined, marks, glyphs)[0]).toMatchObject(glyphs[0]);
  expect(notchStrokeHints(cut, [notch(99, 120)], [glyphs[0]])[0].target).toBeUndefined();
});

it('highlights a single centre for the V and only its stroke for an incomplete group', () => {
  const marks = grouped(99, 75, 'v');
  const glyphs = marks.map(({ seg }) => ({
    points: seg,
    label: 'V-notch',
    lengthMm: Math.hypot(1.5, 5),
  }));
  for (const hint of notchStrokeHints(cut, marks, glyphs)) {
    expect(hint.points).toEqual([p(99, 120), p(99, 75)]);
    expect(hint.label).toBe('Upper corner to centre');
    expect(hint.stroke?.lengthMm).toBe(Math.hypot(1.5, 5));
  }
  const one = notchStrokeHints(cut, marks.slice(0, 1), glyphs.slice(0, 1))[0];
  expect(one.target).toBeUndefined();
  expect(one.points).toEqual(marks[0].seg);
});

it.each(['double', 'triple', 'v'] as const)(
  'measures all strokes of a %s from the same corner to the centre',
  (shape) => {
    const first = grouped(99, 75, shape),
      second = grouped(101, 73, shape);
    const hints = inspectionHints(
      [
        { cut, features: { notches: first } },
        { cut: other, features: { notches: second } },
      ],
      [[], []],
      '',
    );
    const [left, right] = hints.map((h) => h.boundaries.filter((l) => l.target));
    expect(left.map((l) => l.target)).toEqual(first.map((m) => m.seg));
    expect(right.map((l) => l.target)).toEqual(second.map((m) => m.seg));
    for (const l of left) {
      expect(l.label).toMatch(/Upper corner to .*notch centre/);
      expect(l.points).toEqual([p(99, 120), p(99, 75)]);
      expect(l.peer?.mm).toBe(50);
    }
    for (const r of right) expect(r.peer?.mm).toBe(45);
  },
);

it('does not infer identity across groups, split corners or missing strokes', () => {
  const first = { cut, features: { notches: grouped(99, 75, 'double') } };
  const pair = grouped(101, 73, 'double');
  for (const [notches, count] of [
    [pair.slice(1), 0],
    [pair.slice(0, 1), 0],
    [[pair[0], pair[0]], 0],
    [[...pair, pair[0]], 0],
    [[pair[0], { ...pair[1], ...notch(55, 123) }], 0],
    [grouped(101, 73, 'double', 'other'), 2],
    [grouped(101, 73, 'v'), 2],
    [[...pair, notch(101, 60)], 3],
  ] as const) {
    const result = inspectionHints([first, { cut: other, features: { notches } }], [[], []], '');
    const [left, right] = result.map((h) => h.boundaries.filter((l) => l.target));
    expect(left).toHaveLength(2);
    expect(right).toHaveLength(count);
    expect([...left, ...right].every((l) => !l.peer)).toBe(true);
  }
});

it('keeps cuts separate from stitching even if their corner counts differ', () => {
  const hints = inspectionHints(
    [
      { cut, sewing: cut },
      { cut: [...other.slice(0, 3)], sewing: other },
    ],
    [[], []],
    '',
  );
  for (const h of hints) {
    expect(h.boundaries.find((l) => l.label === 'Cut')?.peer).toBeUndefined();
    expect(h.boundaries.filter((l) => l.label === 'Stitching' && l.peer)).toHaveLength(4);
  }
});

it('pairs one known contribution, never an arbitrary part or the garment total', () => {
  const part = { points: [p(2, 2), p(22, 2)], mm: 20 };
  const second = { points: [p(2, 2), p(32, 2)], mm: 30 };
  const hints = inspectionHints([a, b], [[part], [second]], 'Width');
  expect(hints[0].measured[0].peer?.mm).toBe(30);
  expect(hints[1].measured[0].lengthMm).toBe(30);
  for (const parts of [[], [part, part]]) {
    const unpaired = inspectionHints([a, b], [[part], parts], 'Width');
    expect(unpaired.flatMap((h) => h.measured).some((l) => l.peer)).toBe(false);
  }
  expect(
    inspectionHints([a, undefined], [[part], []], 'Width')[0].measured[0].peer,
  ).toBeUndefined();
});

it('measures individual notches along a shallow cap from the left, regardless of winding or mark order', () => {
  const shape = [p(0, 0), p(100, 0), p(100, 100), p(50, 105), p(0, 99)];
  const marks = [notch(80, 102), notch(20, 101.4)];
  const sleeve = { cut: shape, features: { notches: marks } };
  for (const other of [
    undefined,
    { ...sleeve, cut: [...shape].reverse() },
    { ...sleeve, cut: shape.slice(0, 3) },
  ]) {
    const [left, right] = inspectionHints([sleeve, other], [[], []], '');
    const arcs = left.boundaries.filter((l) => l.target);
    expect(arcs).toHaveLength(2);
    expect(arcs[0].label).toBe('Left corner to notch');
    expect(arcs[0].points).toEqual([shape[4], shape[3], marks[0].at]);
    expect(arcs[1].points).toEqual([shape[4], marks[1].at]);
    expect(arcs.every((l) => !l.peer)).toBe(true);
    if (other?.cut.length === 5) expect(right.boundaries.filter((l) => l.target)).toEqual(arcs);
  }
});
