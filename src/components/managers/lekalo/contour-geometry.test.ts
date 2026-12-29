import { beforeAll, describe, expect, it } from 'vitest';
import {
  contourCrossing,
  alongOutline,
  appendContourMove,
  constrainHandle,
  contourMove,
  contourRuns,
  moveStations,
  normalDelta,
  outwardNormal,
  oppositeHandle,
  stationDisplacement,
  zoneLimit,
} from './contour-geometry';
import { insertContourStations, removeContourInsertion } from './contour-insert';
import { readShirtDraftProject } from './draft-project';
import type { ShirtFixture } from './fixture';
import { applyWorkspacePattern } from './workspace-pieces';
import { notchNear } from './notch-mark-tool';
import { markPath } from './pattern-marks';
import { evaluateShirtPom, pomOutlineAnchor } from './points-of-measure';
import { previewShirtSeamSpan } from './sewing';
import {
  applyShirtPieceEdits,
  isShirtPieceEdit,
  shirtPieceDimensions,
  type ShirtPieceEdit,
} from './piece-edits';

const ring = [
  [0, 0],
  [10, 0],
  [20, 0],
  [30, 0],
  [30, 4],
  [20, 4],
  [10, 4],
  [0, 4],
].map(([x, y], i) => ({ vertexId: 'ABCDEFGH'[i]!, pointMm: { x: x!, y: y! } }));
it('measures signed normal travel in millimetres for either winding', () => {
  for (const [points, i] of [
    [ring, 0],
    [[...ring].reverse(), 6],
  ] as const) {
    const axis = outwardNormal(points, i, true)!;
    expect(axis.x).toBeCloseTo(0);
    expect(axis.y).toBeCloseTo(-1);
  }
  const corner = outwardNormal(ring, 0, false)!;
  expect(Math.hypot(corner.x, corner.y)).toBeCloseTo(1);
  expect(corner.x).toBeLessThan(0);
  expect(corner.y).toBeLessThan(0);
  expect(outwardNormal([ring[0]!, ring[0]!], 0, true)).toBeUndefined();
});

const state = {
  removed: [],
  pieces: [
    {
      id: 'panel',
      name: 'Panel',
      outline: ring.map((v) => v.pointMm),
      outlineVertexIds: ring.map((v) => v.vertexId),
    },
  ],
};
it('preserves a notch, a measurement and seam direction when splitting A–B and restoring it', () => {
  const piece = base.pieces[0]!;
  const notch = notchNear(piece, { x: 7, y: 0 })!;
  const anchor = (x: number) => pomOutlineAnchor(base, piece, 'cut', { x, y: 0 });
  const pom = {
    parts: [{ mode: 'along' as const, a: anchor(7), b: anchor(15), direction: 'forward' as const }],
  };
  const { nextState, edit } = insertContourStations(source, base, state, piece, original, 0, {
    kind: 'split',
    ratio: 0.4,
  });
  const split = applyShirtPieceEdits(applyWorkspacePattern(source, nextState), { panel: edit });
  for (const fixture of [base, split, applyWorkspacePattern(source, state)]) {
    expect(markPath(fixture, notch)[0]).toMatchObject({ x: 7, y: 0 });
    expect(evaluateShirtPom(fixture, pom, fixture.projection.sizeToken)?.mm).toBeCloseTo(8);
    const span = previewShirtSeamSpan(fixture, { pieceId: 'panel', from: 'A', to: 'B' });
    expect(span?.samples.map((p) => p.x)).toEqual(fixture === split ? [0, 4, 10] : [0, 10]);
  }
});
let source: ShirtFixture, base: ShirtFixture, original: ShirtPieceEdit;
beforeAll(async () => {
  source = (
    await readShirtDraftProject({
      kind: 'draft',
      id: '00000000-0000-0000-0000-000000000034',
      name: 'Contour',
      size: 'M',
    })
  ).fixture;
  base = applyWorkspacePattern(source, state);
  original = { name: 'Panel', ...shirtPieceDimensions(base.pieces[0]!), moves: [] };
});
describe('contour editing', () => {
  it('only removes independent user insertions from imported outlines', () => {
    const point = { pieceId: 'p', id: 'p:point:x', startId: 'a', endId: 'b', ratio: 0.5 };
    const geometry = { ...state, outlineInsertions: [point] };
    expect(removeContourInsertion(geometry, 'p', point.id, original).outlineInsertions).toEqual([]);
    expect(() => removeContourInsertion(geometry, 'p', 'a', original)).toThrow();
    expect(() =>
      removeContourInsertion(
        { ...state, outlineInsertions: [point, { ...point, id: 'p:point:y', startId: point.id }] },
        'p',
        point.id,
        original,
      ),
    ).toThrow();
    expect(() =>
      removeContourInsertion(geometry, 'p', point.id, {
        ...original,
        moves: [contourMove([{ vertexId: point.id, dx: 1, dy: 0 }])],
      }),
    ).toThrow();
  });
  it('follows the arc across index zero, keeping the opposite side of a narrow panel still', () => {
    const move = moveStations(ring, ['B'], { x: 0, y: -2 }, { before: 14, after: 20 });
    const map = stationDisplacement(ring, move.offsets!, move.radius);
    expect(map({ x: 20, y: 0 }).y).toBe(-1);
    expect(map({ x: 10, y: 4 }).y).toBe(4);
    expect(map({ x: 10, y: 3 }).y).toBe(3);
    expect(map({ x: 10, y: 1 }).y).toBeLessThan(0);
    expect(map({ x: 0, y: 0 }).y).toBeLessThan(0);
    expect(map({ x: 0, y: 4 }).y).toBe(4);
    expect(alongOutline(ring, 1, -1, 12)).toEqual({ x: 0, y: 2 });
    expect(zoneLimit(ring, 7, 1)).toBe(27);
  });
  it('selects separate spans on both sides of a station added to a straight edge', () => {
    const runs = contourRuns(
      ring.map((v, i) => (i === 1 ? { ...v, vertexId: 'panel:point:new' } : v)),
      [],
    );
    expect(runs.get(0)?.endId).toBe('panel:point:new');
    expect(runs.get(1)?.startId).toBe('panel:point:new');
  });
  it('moves a disjoint group rigidly and keeps a fixed station', () => {
    const move = moveStations(ring, ['B', 'D'], { x: 3, y: 0 }, { before: 0, after: 0 });
    expect(move.offsets?.map((o) => o.vertexId)).toEqual(['B', 'D']);
    expect(() =>
      moveStations(
        ring,
        ring.map((v) => v.vertexId),
        { x: 1, y: 0 },
        { before: 0, after: 0 },
      ),
    ).toThrow('fixed');
  });
  it('projects onto a normal and preserves tangent length on the other side', () => {
    const anchor = { x: 0, y: 0 },
      control = { x: 3, y: 4 };
    const n = normalDelta(anchor, control, { x: 4, y: 0 });
    expect(n.x * 3 + n.y * 4).toBeCloseTo(0);
    expect(constrainHandle(anchor, control, { x: 6, y: 8 })).toEqual({ x: 6, y: 8 });
    expect(oppositeHandle(anchor, control, { x: 10, y: 0 })).toEqual({ x: -6, y: -8 });
  });
  it('reopens 250 gestures and continues editing a legacy piece with 120 stored moves', () => {
    const move = contourMove([{ vertexId: 'B', dx: 0, dy: -0.01 }]);
    let edit = original;
    for (let i = 0; i < 250; i++) edit = appendContourMove(edit, move);
    expect(edit.moves).toHaveLength(1);
    const legacy = {
      ...original,
      moves: Array.from({ length: 120 }, () => ({
        vertexId: 'B',
        dx: 0,
        dy: -0.01,
        radius: 12,
        exactVertex: true as const,
      })),
    };
    for (const [input, dy] of [
      [edit, -2.5],
      [appendContourMove(legacy, move), -1.21],
    ] as const) {
      const saved = JSON.parse(JSON.stringify(input));
      expect(isShirtPieceEdit(saved)).toBe(true);
      const shape = applyShirtPieceEdits(base, { panel: saved }).pieces[0]!.contours[0].vertices;
      expect(shape[1]!.pointMm.y).toBeCloseTo(
        base.pieces[0]!.contours[0].vertices[1]!.pointMm.y + dy,
        8,
      );
    }
    expect(
      isShirtPieceEdit({
        ...original,
        moves: [{ ...move, offsets: [...move.offsets!, ...move.offsets!] }],
      }),
    ).toBe(false);
  });
  it.each(['split', 'smooth'] as const)(
    'retains the material anchors during %s after a deformation',
    (kind) => {
      const edit = appendContourMove(original, contourMove([{ vertexId: 'D', dx: 2, dy: 0 }]));
      const shown = applyShirtPieceEdits(base, { panel: edit }).pieces[0]!;
      const {
        nextState,
        edit: next,
        targets,
      } = insertContourStations(
        source,
        base,
        state,
        shown,
        edit,
        3,
        kind === 'split' ? { kind, ratio: 0.25 } : { kind },
      );
      const saved = JSON.parse(JSON.stringify(nextState));
      const vertices = applyShirtPieceEdits(applyWorkspacePattern(source, saved), { panel: next })
        .pieces[0]!.contours[0].vertices;
      expect(vertices).toHaveLength(ring.length + (kind === 'split' ? 1 : 10));
      for (const v of vertices) {
        const p =
          targets.get(v.vertexId) ??
          shown.contours[0].vertices.find((o) => o.vertexId === v.vertexId)!.pointMm;
        expect(v.pointMm.x).toBeCloseTo(p.x, 7);
        expect(v.pointMm.y).toBeCloseTo(p.y, 7);
      }
    },
  );
});

it('marks a real crossing for a rejected preview, never a shared corner', () => {
  const a = { x: 0, y: 0 },
    b = { x: 50, y: 0 },
    c = { x: 50, y: 80 },
    d = { x: 0, y: 80 };
  expect(contourCrossing([a, b, c, d])).toBeUndefined();
  expect(contourCrossing([a, b, b, c, d])).toBeUndefined();
  expect(contourCrossing([a, b, d, c])?.at).toEqual({ x: 25, y: 40 });
});
