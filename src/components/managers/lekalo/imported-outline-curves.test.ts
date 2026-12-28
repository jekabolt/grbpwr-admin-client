import { expect, it } from 'vitest';
import type { ShirtFixture } from './fixture';
import { handleMove } from './contour-geometry';
import { gripsAtStation, importedOutlineCurves } from './imported-outline-curves';
import { isShirtPieceEdit, mapShirtPiece } from './piece-edits';
import { assertPatternOutline } from './workspace-pieces';

function outline() {
  const count = 32;
  const vertices = Array.from({ length: count }, (_, ordinal) => {
    const angle = (ordinal * Math.PI * 2) / count;
    return {
      vertexId: 'v:' + ordinal,
      ordinal,
      pointMm: { x: 100 * Math.cos(angle), y: 100 * Math.sin(angle) },
      normalizedArc: ordinal / count,
    };
  });
  return {
    pieceId: 'circle',
    pieceLineKey: 'circle',
    block: 'circle',
    grainDegrees: 0,
    contours: [{ contourId: 'circle:cut', closed: true, role: 'cut-boundary', vertices }],
    cameraMm: { minX: -100, minY: -100, maxX: 100, maxY: 100, padding: 20 },
    sourceCenterMm: { x: 0, y: 0 },
    positionM: [0, 0, 0],
    rotationRad: [0, 0, 0],
    nativeIndices: vertices.map(({ ordinal }) => ordinal),
    total: count * 200 * Math.sin(Math.PI / count),
  } satisfies ShirtFixture['pieces'][number];
}

it('moves one recovered handle on a wrapped arc while fixing its ends and opposite arc', () => {
  const source = outline();
  const curves = importedOutlineCurves(source, source);
  expect(curves).toHaveLength(4);
  const former = curves[3]!;
  const move = {
    curveControl: 'startControl' as const,
    vertexId: former.startId,
    endVertexId: former.endId,
    dx: 4,
    dy: -7,
    radius: 34,
  };
  const edit = { name: 'Circle', widthMm: 200, heightMm: 200, moves: [move] };
  expect(isShirtPieceEdit(edit)).toBe(true);
  expect(isShirtPieceEdit({ ...edit, moves: [{ ...move, endVertexId: move.vertexId }] })).toBe(
    false,
  );
  const map = mapShirtPiece(source, edit);
  const ring = source.contours[0]!.vertices;
  const displayed = {
    ...source,
    contours: source.contours.map((contour) => ({
      ...contour,
      vertices: contour.vertices.map((vertex) => ({ ...vertex, pointMm: map(vertex.pointMm) })),
    })),
  };
  const changed = importedOutlineCurves(source, displayed);
  expect(changed[3]!.startControl.x).toBeCloseTo(former.startControl.x + move.dx, 9);
  expect(changed[3]!.startControl.y).toBeCloseTo(former.startControl.y + move.dy, 9);
  expect(changed[3]!.endControl.x).toBeCloseTo(former.endControl.x, 9);
  expect(changed[3]!.endControl.y).toBeCloseTo(former.endControl.y, 9);
  for (const index of [0, 12, 24]) {
    expect(map(ring[index]!.pointMm)).toEqual(ring[index]!.pointMm);
  }
  expect(map(ring[27]!.pointMm)).not.toEqual(ring[27]!.pointMm);
  expect(map({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
});

it('keeps dense DXF stations but rejects a new collapsed edge or crossing', () => {
  const sampled = [
    { x: 0, y: 0 },
    { x: 0.025, y: 0 },
    { x: 50, y: 0 },
    { x: 50, y: 40 },
    { x: 0, y: 40 },
  ];
  expect(() => assertPatternOutline(sampled)).toThrow();
  expect(() => assertPatternOutline(sampled, sampled)).not.toThrow();
  const collapsed = sampled.map((point, index) => (index === 1 ? { x: 0.001, y: 0 } : point));
  expect(() => assertPatternOutline(collapsed, sampled)).toThrow();
  const crossed = sampled.map((point, index) => (index === 2 ? { x: -5, y: 45 } : point));
  expect(() => assertPatternOutline(crossed, sampled)).toThrow();
});

it('refits both sides of a selected interior station without changing the wrapped span or moving the anchor', () => {
  const source = outline();
  const curves = importedOutlineCurves(source, source);
  const local = gripsAtStation(source, source, curves, 'v:28');
  expect(local).toHaveLength(5);
  expect(local[3]?.endId).toBe('v:28');
  expect(local[4]?.startId).toBe('v:28');
  expect(local[4]?.endId).toBe('v:0');
  const curve = local[4]!;
  const delta = handleMove(
    source.contours[0].vertices,
    [
      {
        curve,
        handle: 'startControl',
        to: { x: curve.startControl.x + 1, y: curve.startControl.y },
      },
    ],
    false,
  );
  expect(delta.offsets?.map((o) => o.vertexId)).toEqual(['v:29', 'v:30', 'v:31']);
  expect(curves).toHaveLength(4);
  expect(gripsAtStation(source, source, curves, 'v:31')).toEqual(curves);
});
