import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { prepareLekaloShirtFixture } from '../fixture';
import {
  facingPatternPiece,
  planFacingGeometry,
  facingSourceEdges,
  planFacingPath,
} from '../facing-geometry';
import {
  applyWorkspacePattern,
  workspacePatternSchema,
  type WorkspacePatternGeometry,
} from '../workspace-pieces';
import { readPieceGrading, addGradeCopies } from './operations';
import { previewFacing, facingSource } from './derived-facing';
import { signedArea, pathOf } from 'lib/grade-map/geom';
import { shirtStitchingContour } from '../sewing';

it('retains the verified FP_R neckline and refuses to replace missing size-specific sewing with the cut', async () => {
  const file = await readFile('public/lekalo/sample/allsizes-l-m-s-xl-xs.dxf');
  const fixture = await prepareLekaloShirtFixture(Uint8Array.from(file).buffer);
  const pieceId = 'FP_R';
  const edge = facingSourceEdges(fixture, pieceId).find(
    (e) => e.curved && Math.abs(e.lengthMm - 127.91) < 1,
  )!;
  expect(edge.reference.role).toBe('sewing-boundary');
  const settings = {
    pieceId,
    reference: edge.reference,
    widthMm: 30,
    allowanceMm: 8,
    trimStartMm: 5,
    trimEndMm: 3,
    side: 'inside' as const,
  };
  const original = planFacingGeometry(fixture, settings);
  const piece = facingPatternPiece(fixture, pieceId, original, 'neck', 'Neck facing');
  let state: WorkspacePatternGeometry = { removed: [], pieces: [piece] };
  const model = (id: string) => readPieceGrading(applyWorkspacePattern(fixture, state), state, id);
  const { recipe } = facingSource(model('neck'));
  const seam = shirtStitchingContour(fixture, pieceId)!;
  const variant = planFacingPath(
    { points: recipe.path, insideSign: Math.sign(signedArea(seam)) },
    { ...settings, widthMm: 25, allowanceMm: 6, trimStartMm: 6 },
  );
  expect(variant.cut).not.toEqual(original.cut);
  const manual = facingPatternPiece(fixture, pieceId, variant, 'manual', 'Manual facing');
  const both = workspacePatternSchema.parse({ removed: [], pieces: [piece, manual] });
  expect(both.pieces[0].facingOf).toBeUndefined();
  expect(both.pieces[1].facingOf).toBe(pieceId);
  expect(both.pieces[1].facing).toBeUndefined();
  const separate = readPieceGrading(applyWorkspacePattern(fixture, both), both, 'manual');
  expect(() => facingSource(separate)).toThrow(/created from an edge/);
  expect(separate.workspace.pieces[1].outline).toEqual(variant.cut);
  expect(pathOf(variant.source, false)?.total).toBeCloseTo(edge.lengthMm - 9, 6);
  state = addGradeCopies(state, model(pieceId), ['M', 'L1']);
  expect(() => previewFacing(model('neck'), 'link', [{ size: 'L1', sourceSize: 'L1' }])).toThrow(
    /Missing graded sewing/,
  );
}, 60000);
