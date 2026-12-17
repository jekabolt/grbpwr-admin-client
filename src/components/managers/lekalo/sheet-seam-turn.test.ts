import { describe, expect, it } from 'vitest';
import type { ShirtFixture } from './fixture';
import { matchTurn, seamTurnMarks } from './sheet-seam-turn';
import { laySeamTurns } from './sheet-seam-turn-start';
import { sheetSewingLayers } from './sheet-sewing-layers';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import type { ShirtPlacement } from './simulation';

function piece(pieceId: string, x: number, height: number) {
  const vertices = [
    [x, 0],
    [x + 90, 0],
    [x + 90, height],
    [x, height],
  ].map(([x, y]) => ({ pointMm: { x, y } }));
  return {
    pieceId,
    contours: [{ vertices }],
    sourceCenterMm: { x: x + 45, y: height / 2 },
    cameraMm: { minX: x, maxX: x + 90, minY: Math.min(height, 0), maxY: Math.max(height, 0) },
  } as unknown as ShirtFixture['pieces'][number];
}

const pieces = [piece('leaf', 250, -20), piece('body', 0, 100)];
const a = [
  { x: 250, y: 0 },
  { x: 340, y: 0 },
];
const b = [
  { x: 0, y: 0 },
  { x: 90, y: 0 },
];
const seam = {
  id: 'plain',
  direction: 'reversed',
  stitchOn: 'sewing',
  sideA: { pieceId: 'leaf', fitSewingSamples: a },
  sideB: { pieceId: 'body', fitSewingSamples: [...b].reverse() },
} as unknown as ShirtFixture['seams'][number];
const f = { pieces, seams: [seam] } as unknown as ShirtFixture;
const poses: ShirtPlacement[] = pieces.map(({ pieceId }) => ({
  pieceId,
  rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  translationM: [0, 0, 0],
  sourceOriginM: [0, 0, 0],
}));
const ranges = pieces.map(({ pieceId }, i) => ({ pieceId, vertexOffset: i * 3, vertexCount: 3 }));
const flat = [250, 0, 340, 0, 340, -20, 0, 0, 90, 0, 90, 100];
const start = new Float32Array([
  0.25, 0, 0, 1, 0.34, 0, 0, 1, 0.34, -0.02, 0, 1, 0, 0, 0, 1, 0.09, 0, 0, 1, 0.09, 0.1, 0, 1,
]);

describe('whole piece turn on a sewing edge', () => {
  it('refuses a mismatch or a bowed edge even if the endpoints match', () => {
    expect(matchTurn(pieces[0]!, pieces[1]!, a, [b[0]!, { x: 91, y: 0 }])).toBeUndefined();
    expect(matchTurn(pieces[0]!, pieces[1]!, a, [b[0]!, { x: 45, y: 2 }, b[1]!])).toBeUndefined();
  });

  it('registers a reversed edge, leaves the host alone and contacts just this pair', () => {
    const marks = seamTurnMarks(f, seam, 'a');
    expect(marks.map((m) => m.pieceId)).toEqual(['leaf']);
    const fit = { ...f, authoredPatternMarks: marks };
    const world = start.slice();
    laySeamTurns(fit, poses, poses, ranges, flat, world);
    expect(world.slice(12)).toEqual(start.slice(12));
    expect(world[0]).toBeCloseTo(0);
    expect(world[8]).toBeCloseTo(0.09);
    expect(world[9]).toBeCloseTo(0.02);
    expect(world[10]).toBeCloseTo(-2 * SELF_GAP, 6);
    const mesh = {
      panels: ranges.map((r) => ({
        id: r.pieceId,
        vertexStart: r.vertexOffset,
        vertexCount: r.vertexCount,
      })),
      triangles: [
        [0, 1, 2],
        [3, 4, 5],
      ] as const,
      vertices: Array.from({ length: 6 }, (_, i) => ({
        world: [world[i * 4]!, world[i * 4 + 1]!, world[i * 4 + 2]!] as const,
        flat: [0, 0] as const,
      })),
    };
    expect(sheetSewingLayers(fit, mesh, poses)).toEqual([{ a: ['leaf'], b: ['body'] }]);
    expect(sheetSewingLayers(f, mesh, poses)).toBeUndefined();
  });

  it('preserves placement edits and deleted folds', () => {
    const world = start.slice();
    const moved = poses.map((p, i) => (i ? p : { ...p, translationM: [0, 0, 0.1] as const }));
    laySeamTurns(
      { ...f, authoredPatternMarks: seamTurnMarks(f, seam, 'a') },
      moved,
      poses,
      ranges,
      flat,
      world,
    );
    expect(world).toEqual(start);
    laySeamTurns(f, poses, poses, ranges, flat, world);
    expect(world).toEqual(start);
  });
});
