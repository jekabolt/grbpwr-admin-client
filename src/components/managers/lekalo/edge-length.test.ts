import { beforeAll, describe, expect, it } from 'vitest';
import { polylineLength } from 'lib/fusing-dxf/edge-runs';
import { readShirtDraftProject } from './draft-project';
import {
  assertEdgeLengthHoles,
  edgeLengthDisplacement,
  edgeLengthRuns,
  edgeLengthSpan,
  type EdgeLengthAnchor,
} from './edge-length';
import type { ShirtFixture } from './fixture';
import { applyShirtPieceEdits, isShirtPieceEdit, shirtPieceDimensions } from './piece-edits';
import { applyWorkspacePattern } from './workspace-pieces';

const boundary = [
  { vertexId: 'A', pointMm: { x: 0, y: 0 } },
  { vertexId: 'P', pointMm: { x: 20, y: -6 } },
  { vertexId: 'B', pointMm: { x: 50, y: 0 } },
  { vertexId: 'C', pointMm: { x: 50, y: 65 } },
  { vertexId: 'D', pointMm: { x: 0, y: 65 } },
];
let fixture: ShirtFixture;
beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000034',
    name: 'Change length',
    size: 'M',
  });
  fixture = applyWorkspacePattern(draft, {
    removed: [],
    pieces: [
      {
        id: 'panel',
        name: 'Panel',
        outline: boundary.map(({ pointMm }) => pointMm),
        outlineVertexIds: boundary.map(({ vertexId }) => vertexId),
      },
    ],
  });
});

describe('change length', () => {
  it('uses the entire curve for a click on either tessellated segment', () => {
    const runs = edgeLengthRuns(boundary);
    expect(runs.get(0)).toEqual({ startId: 'A', endId: 'B' });
    expect(runs.get(1)).toEqual(runs.get(0));
    expect(edgeLengthSpan(boundary, 'D', 'A')?.map(({ vertexId }) => vertexId)).toEqual(['D', 'A']);
    expect(
      polylineLength(edgeLengthSpan(boundary, 'A', 'B')!.map(({ pointMm }) => pointMm)),
    ).toBeGreaterThan(50);
  });

  it.each(['start', 'end', 'center'] as const)(
    'sets an exact curved length with the %s anchor',
    (anchor: EdgeLengthAnchor) => {
      const curve = boundary.slice(0, 3).map(({ pointMm }) => pointMm);
      const map = edgeLengthDisplacement(
        boundary,
        'A',
        'B',
        {
          scale: 75 / polylineLength(curve),
          anchor,
          lockNeighbors: true,
        },
        22,
      );
      const resized = curve.map(map);
      expect(polylineLength(resized)).toBeCloseTo(75, 9);
      if (anchor === 'start') expect(resized[0]).toEqual(curve[0]);
      if (anchor === 'end') expect(resized[2]).toEqual(curve[2]);
      if (anchor === 'center') expect((resized[0]!.x + resized[2]!.x) / 2).toBeCloseTo(25, 9);
      expect(map(boundary[3]!.pointMm)).toEqual(boundary[3]!.pointMm);
    },
  );

  it('rejects a resize that pushes a mapped hole outside the cut outline', () => {
    const outline = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 30 }, { x: 0, y: 30 }];
    const hole = [{ x: 95, y: 27 }, { x: 98, y: 27 }, { x: 98, y: 29 }, { x: 95, y: 29 }];
    const points = outline.map((pointMm, index) => ({ pointMm, vertexId: String(index) }));
    const move = edgeLengthDisplacement(points, '0', '1', {
      scale: 1.4, anchor: 'start', lockNeighbors: true,
    }, 80);
    expect(() => assertEdgeLengthHoles(outline, [hole])).not.toThrow();
    expect(() => assertEdgeLengthHoles(outline.map(move), [hole.map(move)])).toThrow('cut-outs');
  });

  it('keeps straight-line direction and fixed endpoint in the persisted piece edit', () => {
    const piece = fixture.pieces[0]!;
    const edit = {
      name: 'Panel',
      ...shirtPieceDimensions(piece),
      moves: [
        {
          vertexId: 'B',
          endVertexId: 'C',
          dx: 0,
          dy: 0,
          radius: 32,
          edgeLength: { scale: 1.2, anchor: 'end' as const },
        },
      ],
    };
    expect(isShirtPieceEdit(JSON.parse(JSON.stringify(edit)))).toBe(true);
    const output = applyShirtPieceEdits(fixture, { panel: edit });
    const resized = edgeLengthSpan(output.pieces[0]!.contours[0].vertices, 'B', 'C')!;
    expect(polylineLength(resized.map(({ pointMm }) => pointMm))).toBeCloseTo(78, 9);
    expect(resized[0]!.pointMm.x).toBe(resized[1]!.pointMm.x);
    expect(resized[1]!.pointMm).toEqual(piece.contours[0].vertices[3]!.pointMm);
  });
});
