import { beforeAll, describe, expect, it } from 'vitest';
import { dist, signedArea } from 'lib/grade-map/geom';
import { ringSelfIntersects } from 'components/managers/lekalo/vendor/lib/fusing-dxf/spline';
import { blendDartCut, foldDartOutline } from './dart-fold';
import { dartDrawingSnapTargets, drawingSnapTargets } from './drawing-snap';
import { closedDartPreview } from './canvas-display';
import { applyShirtDarts, shirtDartsSchema, type ShirtDart } from './darts';
import { readShirtDraftProject } from './draft-project';
import type { ShirtFixture } from './fixture';
import { toPieceFraction } from './pattern-marks';
import { shirtGeneratedCut } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';

const outline = [{ x: 0, y: 0 }, { x: 180, y: 0 }, { x: 180, y: 150 }, { x: 0, y: 150 }];
const feet = [{ x: 75, y: 0 }, { x: 105, y: 0 }] as const;
const tip = { x: 89, y: 65 };
let fixture: ShirtFixture;
let dart: Extract<ShirtDart, { kind: 'edge' }>;
beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000035', name: 'Close dart', size: 'M',
  });
  fixture = applyWorkspacePattern(draft, {
    removed: [], pieces: [{ id: 'panel', name: 'Panel', outline, outlineVertexIds: ['A', 'B', 'C', 'D'] }],
  });
  dart = { id: 'dart1', pieceId: fixture.pieces[0]!.pieceId, kind: 'edge', style: 'take-in', widthMm: 30,
    startId: 'A', endId: 'B', mouth: 0.5, tip: toPieceFraction(fixture.pieces[0]!, tip) };
});

describe('edge dart folding and trueing', () => {
  it('joins both feet on the chosen leg without modifying the input contour', () => {
    const first = foldDartOutline(outline, tip, feet, 'start')!;
    const second = foldDartOutline(outline, tip, feet, 'end')!;
    expect(first.fold(tip)).toEqual(tip);
    expect(dist(first.fold(feet[0]), feet[0])).toBeLessThan(1e-8);
    expect(dist(first.fold(feet[0]), first.fold(feet[1]))).toBeLessThan(1e-8);
    expect(dist(second.fold(feet[1]), feet[1])).toBeLessThan(1e-8);
    expect(first.outline).not.toEqual(second.outline);
    expect(outline).toHaveLength(4);
    expect(ringSelfIntersects(first.outline)).toBe(false);
  });

  it.each(['start', 'end'] as const)('trues the open cutting outline toward the %s leg', (direction) => {
    const open = blendDartCut(outline, tip, feet, direction)!;
    expect(open.cutOutline).toEqual(expect.arrayContaining(outline));
    expect(open.cutOutline).toContain(open.cap[1]);
    expect(open.cap[1]!.y).toBeLessThan(0);
    expect(ringSelfIntersects(open.cutOutline)).toBe(false);
    const closed = foldDartOutline(open.cutOutline, tip, feet, direction)!.outline;
    const join = closed[0]!;
    const before = closed.at(-1)!;
    const after = closed[1]!;
    const joinDot = ((join.x - before.x) * (after.x - join.x) + (join.y - before.y) * (after.y - join.y)) /
      (dist(join, before) * dist(join, after));
    expect(joinDot).toBeGreaterThan(0.995);
  });

  it('preserves winding, adds new cut geometry and keeps the original sew legs in the fixture', () => {
    expect(signedArea(blendDartCut([...outline].reverse(), tip, feet, 'start')!.cutOutline)).toBeLessThan(0);
    const original = applyShirtDarts(fixture, [dart], true);
    const saved = shirtDartsSchema.parse([{ ...dart, foldToward: 'end', blend: true }]);
    const blended = applyShirtDarts(fixture, saved, true);
    const current = blended.authoredDarts![0]!;
    expect(current.dart).toEqual(saved[0]);
    expect(current.left).toEqual(original.authoredDarts![0]!.left);
    expect(current.right).toEqual(original.authoredDarts![0]!.right);
    expect(current.cutOutline!.length).toBeGreaterThan(outline.length);
    expect(shirtGeneratedCut(blended, dart.pieceId)).toEqual(current.cutOutline);
    expect(shirtGeneratedCut(original, dart.pieceId)).toBeUndefined();
  });

  it('rejects a blend across a corner or a closure without a valid mouth', () => {
    expect(blendDartCut(outline, tip, [{ x: 0.2, y: 0 }, { x: 12, y: 0 }], 'start')).toBeUndefined();
    expect(foldDartOutline(outline, tip, [tip, tip], 'start')).toBeUndefined();
  });

  it('folds two nearby darts on the same edge in the canvas preview', () => {
    const piece = fixture.pieces[0]!;
    const first = { ...dart, id: 'first', widthMm: 25, mouth: 52.5 / 180,
      tip: toPieceFraction(piece, { x: 50, y: 65 }) };
    const second = { ...dart, id: 'second', widthMm: 25, mouth: 92.5 / 180,
      tip: toPieceFraction(piece, { x: 92, y: 65 }) };
    const sewn = applyShirtDarts(fixture, [first, second], true);
    const preview = closedDartPreview(sewn, piece.pieceId, outline)!;
    expect([...preview.closed]).toEqual(['first', 'second']);
    expect(ringSelfIntersects(preview.outline!)).toBe(false);
  });

  it('keeps an existing cutting correction when a conflicting spread dart is rejected', () => {
    const piece = fixture.pieces[0]!;
    const blend = { ...dart, mouth: 50 / 180,
      tip: toPieceFraction(piece, { x: 50, y: 65 }), blend: true as const };
    const spread = { ...dart, id: 'spread', mouth: 120 / 180, style: 'keep-edge' as const,
      tip: toPieceFraction(piece, { x: 120, y: 65 }) };
    expect(() => applyShirtDarts(fixture, [blend, spread], true)).toThrow('Keep edge');
    expect(() => applyShirtDarts(fixture, [spread, blend], true)).toThrow('Keep edge');
    expect(shirtGeneratedCut(applyShirtDarts(fixture, [blend, spread]), piece.pieceId))
      .toEqual(shirtGeneratedCut(applyShirtDarts(fixture, [blend]), piece.pieceId));
  });
});


it('snaps a take-in dart to the stitch contour and true edge mids, with a separate cut profile', async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000075', name: 'Dart snap', size: 'M',
  });
  const sewing = [{ x: 8, y: 10 }, { x: 38, y: 10 }, { x: 160, y: 10 }, { x: 160, y: 140 }, { x: 8, y: 140 }];
  const panel = applyWorkspacePattern(draft, {
    removed: [], pieces: [{ id: 'panel', name: 'Panel', outline, sewing }],
  });
  const common = drawingSnapTargets(panel, [], () => true, new Map());
  const targets = dartDrawingSnapTargets(panel, common);
  const local = (scope: keyof typeof targets, label: string) =>
    [...(targets[scope].get('panel')!.pointLabels ?? [])].flatMap(([point, kind]) => kind === label ? [point] : []);

  expect(local('stitch', 'Edge midpoint')).toContainEqual({ x: 84, y: 10 });
  expect(local('cut', 'Edge midpoint')).toContainEqual({ x: 90, y: 0 });
  expect(local('interior', 'Piece center')).toEqual([{ x: 84, y: 75 }]);
  expect(targets.interior.get('panel')!.paths).toContainEqual({
    points: [{ x: 84, y: 10 }, { x: 84, y: 140 }], closed: false, label: 'Piece centerline',
  });
});
