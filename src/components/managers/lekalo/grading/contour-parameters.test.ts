import { expect, it, vi } from 'vitest';
import type { ShirtFixture } from '../fixture';
import { sizeRangeArchiveSchema } from './grade-archive';
import {
  editWorkspaceCurve,
  editWorkspaceOutline,
  readWorkspacePattern,
  sampleWorkspaceCubic,
  workspacePatternKey,
  workspacePatternSchema,
} from '../workspace-pieces';
import { handleMove } from '../contour-geometry';
import { parameters } from '../contour-cubic';

const first = { x: 0, y: 0 },
  last = { x: 100, y: 0 };
const curve = {
  startId: 'a',
  endId: 'd',
  startControl: { x: 0, y: -10 },
  endControl: { x: 100, y: -10 },
  parameters: [0, 0.2, 0.7, 1],
};
const point = (t: number, c = curve.startControl) =>
  sampleWorkspaceCubic(first, c, curve.endControl, last, t);
const piece = {
  id: 'front',
  name: 'Front',
  outlineVertexIds: ['a', 'b', 'c', 'd', 'e', 'f'],
  outline: [first, point(0.2), point(0.7), last, { x: 100, y: 70 }, { x: 0, y: 70 }],
  outlineCurves: [curve],
};
function reopen(value: unknown) {
  return workspacePatternSchema.parse(JSON.parse(JSON.stringify({ pieces: [value], removed: [] })))
    .pieces[0]!;
}

it('preserves local bytes and refuses partial size imports with unfamiliar contour fields', () => {
  const fixture = { sha256: 'future', projection: { sizeToken: 'M' } } as ShirtFixture;
  const key = workspacePatternKey(fixture);
  const geometry = { pieces: [piece], removed: [] };
  const archive = (value: unknown) =>
    sizeRangeArchiveSchema.safeParse({
      base: 'M',
      rows: [
        {
          size: 'L',
          independent: true,
          cut: { sha256: 'a'.repeat(64), geometry: value, edits: {} },
        },
      ],
    });
  expect(archive(geometry).success).toBe(true);
  let bytes = JSON.stringify(geometry);
  const setItem = vi.fn();
  const removeItem = vi.fn();
  vi.stubGlobal('localStorage', {
    getItem: (id: string) => (id === key ? bytes : null),
    setItem,
    removeItem,
  });
  try {
    expect(readWorkspacePattern(fixture)).toEqual(geometry);
    for (const future of [
      { ...geometry, contourConstraints: [] },
      { ...geometry, pieces: [{ ...piece, inheritedAllowance: 12 }] },
      { ...geometry, pieces: [{ ...piece, outlineCurves: [{ ...curve, weights: [1, 2, 1] }] }] },
      { ...geometry, symmetryLinks: [{ a: 'front', b: 'back', sewing: false, reversed: true }] },
    ]) {
      bytes = JSON.stringify(future);
      expect(() => readWorkspacePattern(fixture)).toThrow(/version that saved it/);
      expect(archive(future).success).toBe(false);
    }
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('keeps the original non-uniform material stations during save and control movement', () => {
  const saved = reopen(piece);
  expect(saved.outlineCurves).toEqual([curve]);
  expect(editWorkspaceCurve(saved, 0, 'startControl', curve.startControl, first).outline).toEqual(
    piece.outline,
  );
  const control = { x: 0, y: -20 };
  const moved = editWorkspaceCurve(saved, 0, 'startControl', control, first);
  expect(moved.outline.slice(1, 3)).toEqual([point(0.2, control), point(0.7, control)]);
  const vertices = piece.outline.map((pointMm, i) => ({
    pointMm,
    vertexId: piece.outlineVertexIds[i]!,
    normalizedArc: i / 6,
  }));
  const move = handleMove(vertices, [{ curve, handle: 'startControl', to: control }], true);
  if (!move.offsets) throw Error('Expected curve offsets');
  for (const [index, id] of ['b', 'c'].entries()) {
    const offset = move.offsets.find((o) => o.vertexId === id)!;
    expect(offset.dy).toBeCloseTo(moved.outline[index + 1]!.y - piece.outline[index + 1]!.y, 9);
  }
});

it('splits at the curve location and recovers the original stations when rejoined', () => {
  const split = reopen(editWorkspaceOutline(piece, 'b', 'split', first, 0.4, 'front:point:1'));
  expect(split.outlineVertexIds?.[2]).toBe('front:point:1');
  expect(split.outlineCurves).toHaveLength(2);
  expect(split.outline[2]!.x).toBeCloseTo(point(0.4).x, 9);
  expect(split.outline[2]!.y).toBeCloseTo(point(0.4).y, 9);
  const restored = reopen(editWorkspaceOutline(split, 'front:point:1', 'delete', first));
  expect(restored.outlineVertexIds).toEqual(piece.outlineVertexIds);
  expect(restored.outline).toEqual(piece.outline);
  expect(restored.outlineCurves).toHaveLength(1);
  curve.parameters.forEach((v, i) =>
    expect(restored.outlineCurves![0]!.parameters![i]).toBeCloseTo(v, 10),
  );
  expect(restored.outlineCurves![0]!.startControl.y).toBeCloseTo(-10, 9);
});

it('retains the remaining positions after deleting a sample and falls back uniformly for old or inconsistent data', () => {
  expect(
    reopen(editWorkspaceOutline(piece, 'b', 'delete', first)).outlineCurves![0]!.parameters,
  ).toEqual([0, 0.7, 1]);
  for (const times of [undefined, [0, 1], [0, 0.8, 0.2, 1]]) {
    expect(parameters({ ...curve, parameters: times }, 3)).toEqual([0, 1 / 3, 2 / 3, 1]);
  }
});

it('rejects malformed or outdated saved stations without rejecting a legacy curve', () => {
  const read = (ts?: number[]) =>
    reopen({ ...piece, outlineCurves: [{ ...curve, parameters: ts }] });
  expect(read().outline).toEqual(piece.outline);
  for (const ts of [
    [0, 1],
    [0, 0.5, 0.5, 1],
    [0, 0.8, 0.2, 1],
    [0.1, 0.2, 0.7, 1],
  ]) {
    expect(() => read(ts)).toThrow();
  }
});
