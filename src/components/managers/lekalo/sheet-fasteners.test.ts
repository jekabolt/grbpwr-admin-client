import { expect, it, vi } from 'vitest';
import { markedRow, sewnButtonReturns } from './sheet-fasteners';
import { readShirtFasteners, type ShirtFastener } from './fasteners';
import type { ShirtFixture } from './fixture';

const fold: Parameters<typeof markedRow>[1] = { a: [0, 100], b: [0, -100], side: -1 };
function line(x: number, y: number, dx: number, dy: number) {
  return {
    pts: [
      { x: x - dx, y: y - dy },
      { x: x + dx, y: y + dy },
    ],
  };
}
const back = line(-25, 30, 12, 0);
const dot = { x: 25, y: 30 };

it('keeps edits and removals ahead of the closures on the original sheet', () => {
  const point = { x: 0.5, y: 0.5 };
  const pair: ShirtFastener = {
    id: 'one',
    name: 'button',
    holeAngle: 0,
    diameterMm: 12,
    a: { pieceId: 'a', point },
    b: { pieceId: 'b', point },
  };
  const fixture = {
    sha256: 'a',
    projection: { sizeToken: 'base' },
    pieces: [{ pieceId: 'a' }, { pieceId: 'b' }],
    sheetLayers: { fasteners: [pair] },
  } as unknown as ShirtFixture;
  const getItem = vi.fn<() => string | null>(() => null);
  vi.stubGlobal('localStorage', { getItem });
  try {
    expect(readShirtFasteners(fixture)).toEqual([pair]);
    getItem.mockReturnValue(JSON.stringify([{ ...pair, initiallyOpen: true }]));
    expect(readShirtFasteners(fixture)[0]?.initiallyOpen).toBe(true);
    getItem.mockReturnValue('[]');
    expect(readShirtFasteners(fixture)).toEqual([]);
  } finally {
    vi.unstubAllGlobals();
  }
});

it('recognizes a straight buttonhole only if the turned ply carries its matching centre', () => {
  const opening = [line(25, 30, 11, 0), ...[14, 25, 36].map((x) => line(x, 30, 0, 3))];
  const marks = [...opening, back];
  expect(markedRow(marks, fold, 'hole', 19)).toEqual([
    { centre: dot, mate: { x: -25, y: 30 }, angle: 0 },
  ]);
  expect(markedRow(opening, fold, 'hole', 19)).toEqual([]);
  expect(markedRow([...marks, back], fold, 'hole', 19)).toEqual([]);
  expect(markedRow(marks, fold, 'hole', 26)).toEqual([]);
  expect(markedRow(marks, fold, 'button', 16)).toEqual([]);
  expect(markedRow(marks.slice(1), fold, 'hole', 19)).toEqual([]);
});

it('requires a circle, cross and registration on the opposite ply for a button', () => {
  const ring = Array.from({ length: 16 }, (_, i) => ({
    x: dot.x + 10 * Math.cos((i * Math.PI) / 8),
    y: dot.y + 10 * Math.sin((i * Math.PI) / 8),
  }));
  const marks = [line(25, 30, 5, 0), line(25, 30, 0, 5), { pts: ring, closed: true }, back];
  expect(markedRow(marks, fold, 'button', 16)).toEqual([
    { centre: dot, mate: { x: -25, y: 30 }, angle: 0 },
  ]);
  expect(markedRow(marks, fold, 'button', 24)).toEqual([]);
  expect(markedRow(marks, fold, 'hole', 16)).toEqual([]);
  expect(markedRow([...marks, { pts: ring, closed: true }], fold, 'button', 16)).toEqual([]);
  for (const index of marks.keys())
    expect(
      markedRow(
        marks.filter((_, i) => i !== index),
        fold,
        'button',
        16,
      ),
    ).toEqual([]);
});

it('takes the actual return mark only while the original folded button is present', () => {
  const ring = Array.from({ length: 16 }, (_, i) => ({
    x: dot.x + 10 * Math.cos((i * Math.PI) / 8),
    y: dot.y + 10 * Math.sin((i * Math.PI) / 8),
  }));
  const shifted = line(-25, 30.01, 12, 0);
  const marks = [line(25, 30, 5, 0), line(25, 30, 0, 5), { pts: ring, closed: true }, shifted];
  const a = { pieceId: 'strip', point: { x: 0.75, y: 0.65 } };
  const button = {
    id: 'one',
    name: 'one',
    a,
    b: { ...a, pieceId: 'eye' },
    diameterMm: 16,
    holeAngle: 0,
  };
  const turn = {
    id: 'turn',
    pieceId: 'strip',
    mode: 'line',
    points: [
      { x: 0.5, y: 1 },
      { x: 0.5, y: 0 },
    ],
    clothFold: { side: -1, toward: 'inside', preFold: true, angle: 180, beforeSewing: true },
  };
  const fixture = {
    pieces: [
      {
        pieceId: 'strip',
        pieceLineKey: 'key',
        cameraMm: { minX: -50, minY: -100, maxX: 50, maxY: 100 },
      },
    ],
    pieceFeatures: { get: () => ({ internal: marks }) },
    sheetLayers: { fasteners: [button], folds: [turn] },
    authoredFasteners: [button],
    authoredPatternMarks: [turn],
  } as unknown as ShirtFixture;
  const read = (edits: Partial<ShirtFixture> = {}) =>
    sewnButtonReturns({ ...fixture, ...edits }, 'strip');
  expect(read().get('one')).toEqual({ x: -25, y: 30.01 });
  expect(read({ authoredFasteners: [] }).size).toBe(0);
  const moved = { ...a, point: { ...a.point, x: a.point.x + 0.0001 } };
  expect(read({ authoredFasteners: [{ ...button, a: moved }] }).size).toBe(0);
  const [m] = fixture.authoredPatternMarks!;
  for (const edited of [
    [],
    [m!, m!],
    [{ ...m!, skipFitting: true as const }],
    [{ ...m!, points: [...m!.points].reverse() }],
    [{ ...m!, clothFold: { ...m!.clothFold!, angle: 90 } }],
  ])
    expect(read({ authoredPatternMarks: edited }).size).toBe(0);
  marks.push(back);
  expect(read().size).toBe(0);
});
