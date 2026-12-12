import { beforeAll, describe, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import type { ShirtFixture } from './fixture';
import { applyShirtPieceEdits } from './piece-edits';
import { seamLengthDiagnostics } from './seam-length-check';
import {
  applyShirtCustomSeams,
  previewShirtStitchingSide,
  shirtSeamDisplayLengths,
  shirtSeamDisplaySides,
} from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';

function rectangle(left: number, bottom: number, right: number, top: number) {
  return [
    { x: left, y: bottom },
    { x: right, y: bottom },
    { x: right, y: top },
    { x: left, y: top },
  ];
}

let fixture: ShirtFixture;
beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000022',
    name: 'Sewing line display',
    size: 'M',
  });
  const outline = rectangle(0, 0, 100, 150);
  const base = applyWorkspacePattern(draft, {
    removed: [],
    pieces: [
      { id: 'front', name: 'Front', outline, sewing: rectangle(10, 10, 90, 140) },
      { id: 'back', name: 'Back', outline },
    ],
  });
  fixture = applyShirtCustomSeams(base, [
    {
      id: 'side',
      name: 'Side seam',
      direction: 'reversed',
      stitchOn: 'cut',
      a: { pieceId: 'front', from: 'front:cut:1', to: 'front:cut:2', walkBackward: true },
      b: { pieceId: 'back', from: 'back:cut:3', to: 'back:cut:0', crossesOrigin: true },
    },
  ]);
});

describe('2D seam display', () => {
  it('uses the available sewing run and keeps the original span for the side with one contour', () => {
    const seam = fixture.seams[0]!;
    const [[front], [back]] = shirtSeamDisplaySides(fixture, seam);
    expect(front?.samples).toEqual([
      { x: 90, y: 10 },
      { x: 90, y: 140 },
    ]);
    expect(front?.walkBackward).toBe(true);
    expect(back).toBe(seam.sideB);
    expect(shirtSeamDisplayLengths(fixture, seam)).toEqual([130, seam.sideB.lengthMm]);
    expect(previewShirtStitchingSide(fixture, seam.sideA, seam.stitchOn)).toBe(seam.sideA);
  });

  it('uses an imported sewing boundary even without a paired allowance feature', () => {
    const imported = { ...fixture, pieceFeatures: new Map() };
    expect(shirtSeamDisplayLengths(imported, fixture.seams[0]!)[0]).toBeCloseTo(130);
  });

  it('checks the 130 mm stitch line rather than the 150 mm cut edge across the 10 mm allowance', () => {
    const { measured, unavailable } = seamLengthDiagnostics(fixture);
    expect(fixture.seams[0]!.sideA.lengthMm).toBeCloseTo(150);
    expect(measured).toHaveLength(1);
    expect(measured[0]!.a).toBeCloseTo(130);
    expect(measured[0]!.differenceMm).toBeCloseTo(20);
    expect(unavailable).toHaveLength(0);
  });

  it('returns the stitch geometry when seam editing displays the explicitly chosen cut edge', () => {
    const seam = { ...fixture.seams[0]!, proportional: true as const };
    const check = seamLengthDiagnostics({ ...fixture, seams: [seam] }).measured[0]!;
    expect(shirtSeamDisplayLengths(fixture, seam)[0]).toBeCloseTo(150);
    expect(check.a).toBeCloseTo(130);
    expect(check.sides[0][0]?.samples).toEqual([{ x: 90, y: 10 }, { x: 90, y: 140 }]);
  });

  it('keeps the existing stitch line when changing an imported seam allowance', () => {
    const adjusted = applyShirtPieceEdits(fixture, {
      front: { name: 'Front', widthMm: 100, heightMm: 150, allowanceMm: 18, moves: [] },
    });
    const check = seamLengthDiagnostics(adjusted).measured[0]!;
    expect(check.a).toBeCloseTo(130);
    expect(check.sides[0][0]?.samples).toEqual([{ x: 90, y: 10 }, { x: 90, y: 140 }]);
  });

  it('reports an unresolved stitch path instead of comparing against the cut span', () => {
    const seam = fixture.seams[0]!;
    const sideA = { ...seam.sideA, samples: [{ x: 100, y: 1 }, { x: 100, y: 9 }] };
    const unresolved = { ...seam, sideA };
    const { measured, unavailable } = seamLengthDiagnostics({ ...fixture, seams: [unresolved] });
    expect(shirtSeamDisplaySides(fixture, unresolved)[0][0]).toBe(sideA);
    expect(measured).toHaveLength(0);
    expect(unavailable).toEqual([unresolved]);
  });
});
