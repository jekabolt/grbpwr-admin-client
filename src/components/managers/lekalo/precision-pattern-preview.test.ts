import { expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import { comparePrecisionEdit } from './precision-pattern-preview';
import { applyShirtCustomSeams } from './sewing';
import { applyWorkspacePattern, withWorkspaceBoundary } from './workspace-pieces';

it('compares exact cut and sewing geometry while retaining both sides of each affected seam', async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000001',
    name: 'Precision preview',
    size: 'M',
  });
  const outline = [
    { x: 0, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 150 },
    { x: 0, y: 150 },
  ];
  const sewing = [
    { x: 10, y: 10 },
    { x: 90, y: 10 },
    { x: 90, y: 140 },
    { x: 10, y: 140 },
  ];
  const pieces = ['front', 'back'].map((id) => ({ id, name: id, outline, sewing }));
  const workspace = { removed: [], pieces };
  const geometry = applyWorkspacePattern(draft, workspace);
  const seams = [
    {
      id: 'side',
      name: 'Side seam',
      direction: 'same' as const,
      a: { pieceId: 'front', from: 'front:cut:1', to: 'front:cut:2' },
      b: { pieceId: 'back', from: 'back:cut:1', to: 'back:cut:2' },
    },
  ];
  const before = applyShirtCustomSeams(geometry, seams);
  const original = geometry.tableProjection.pieces
    .find(({ pieceId }) => pieceId === 'front')!
    .contours.find(({ role }) => role === 'sewing-boundary')!;
  const frontBoundary = {
    pieceId: 'front',
    role: 'sewing-boundary' as const,
    points: original.vertices.map(({ pointMm }) => pointMm),
    vertexIds: original.vertices.map(({ vertexId }) => vertexId),
  };
  const points = frontBoundary.points.map((point, index) =>
    index === 1 ? { ...point, y: point.y + 20 } : point,
  );
  const proposal = withWorkspaceBoundary(workspace, geometry, { ...frontBoundary, points });
  const after = applyShirtCustomSeams(applyWorkspacePattern(draft, proposal), seams);
  const preview = comparePrecisionEdit(before, after, 'front', {
    sewingDimensions: true,
    pointShiftMm: 20,
  });
  expect(preview.pointShiftMm).toBe(20);
  expect(preview.pieces.get('front')).toEqual([
    { before: frontBoundary.points, after: points, closed: true },
  ]);
  expect(preview.pieces.has('back')).toBe(false);
  expect(preview.seams).toEqual([
    expect.objectContaining({ id: 'side', before: [130, 130], sideNames: ['front', 'back'] }),
  ]);
  expect(preview.seams[0]!.after?.[0]).toBeCloseTo(110, 8);
  expect(preview.seams[0]!.after?.[1]).toBeCloseTo(130, 8);
  expect(preview.seams[0]!.sides.flat().map(({ pieceId }) => pieceId)).toEqual(['front', 'back']);

  const split = withWorkspaceBoundary(workspace, geometry, {
    ...frontBoundary,
    points: [
      ...frontBoundary.points.slice(0, 2),
      { x: points[1]!.x, y: (frontBoundary.points[1]!.y + frontBoundary.points[2]!.y) / 2 },
      ...frontBoundary.points.slice(2),
    ],
    vertexIds: [
      ...frontBoundary.vertexIds.slice(0, 2),
      'front:midpoint',
      ...frontBoundary.vertexIds.slice(2),
    ],
  });
  const divided = applyShirtCustomSeams(applyWorkspacePattern(draft, split), seams);
  expect(comparePrecisionEdit(before, divided, 'front').seams).toEqual([]);

  const seam = after.seams[0]!;
  const coincident = [
    { x: 90, y: 80 },
    { x: 90, y: 80 },
  ];
  const unmeasurable = {
    ...after,
    seams: [{ ...seam, sideA: { ...seam.sideA, samples: coincident } }],
  };
  const failed = comparePrecisionEdit(before, unmeasurable, 'front').seams[0];
  expect(failed?.before).toEqual([130, 130]);
  expect(failed?.after).toBeUndefined();
  expect(failed?.sideNames).toEqual(['front', 'back']);
});
