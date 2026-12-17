import { beforeAll, describe, expect, it } from 'vitest';
import { dist, signedArea } from 'lib/grade-map/geom';
import { readShirtDraftProject } from './draft-project';
import type { ShirtFixture } from './fixture';
import { equalDartTip, intersectDartAxes, rotateDartGeometry } from './rotate-dart';
import { applyWorkspacePattern, saveWorkspaceBoundaries } from './workspace-pieces';
import { applyShirtDarts, shirtDartsSchema } from './darts';
import { toPieceFraction } from './pattern-marks';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';

const outline = [{ x: 0, y: 0 }, { x: 210, y: 0 }, { x: 210, y: 170 }, { x: 0, y: 170 }];
const state = { removed: [], pieces: [{ id: 'a', name: 'A', outline }] };
const feet = [{ x: 84, y: 0 }, { x: 116, y: 0 }] as const;
const pivot = { x: 100, y: 80 };
const target = { x: 210, y: 100 };
let draft: ShirtFixture;
let base: ShirtFixture;
function rotate(fraction: number, fixed: 'before' | 'after' = 'before') {
  return rotateDartGeometry(base.pieces[0]!, feet, pivot, target, { fraction, fixed }, 'qa');
}

beforeAll(async () => {
  ({ fixture: draft } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000057', name: 'Rotate QA', size: 'M',
  }));
  base = applyWorkspacePattern(draft, state);
});

describe('rotate dart', () => {
  it.each(['before', 'after'] as const)('closes the old dart and holds the selected panel (%s)', (fixed) => {
    const result = rotate(1, fixed);
    const [a, b] = result.opening.map(({ pointMm }) => pointMm);
    expect(result.retained).toBeUndefined();
    expect(result.map(fixed === 'before' ? outline[0]! : outline[1]!)).toEqual(fixed === 'before' ? outline[0] : outline[1]);
    expect(dist(a!, pivot)).toBeCloseTo(dist(b!, pivot), 8);
    expect(result.tip).toEqual(pivot);
    const sourceArea = Math.abs(signedArea(outline)) - Math.abs(signedArea([...feet, pivot]));
    const movedArea = Math.abs(signedArea(result.outline)) - Math.abs(signedArea([a!, b!, pivot]));
    expect(sourceArea).toBeCloseTo(movedArea, 8);
  });

  it('preserves the total sewn area when splitting and saves both physical darts', () => {
    const result = rotate(0.55);
    const opened = result.opening.map(({ pointMm }) => pointMm);
    const retained = result.retained!.map(({ pointMm }) => pointMm);
    const sourceArea = Math.abs(signedArea(outline)) - Math.abs(signedArea([...feet, pivot]));
    const movedArea = Math.abs(signedArea(result.outline)) -
      Math.abs(signedArea([...opened, pivot])) - Math.abs(signedArea([...retained, pivot]));
    expect(sourceArea).toBeCloseTo(movedArea, 8);
    const workspace = saveWorkspaceBoundaries(state, [{
      pieceId: 'a', role: 'cut-boundary', points: result.outline, vertexIds: result.vertices.map(({ vertexId }) => vertexId),
    }]);
    const updated = applyWorkspacePattern(draft, workspace);
    const operations = shirtDartsSchema.parse([result.retained!, result.opening].map(([a, b], index) => ({
      id: 'dart-' + index, kind: 'edge', pieceId: 'a', style: 'take-in', mouth: 0.5,
      widthMm: dist(a.pointMm, b.pointMm), startId: a.vertexId, endId: b.vertexId, fixedMouth: true,
      tip: toPieceFraction(updated.pieces[0]!, pivot),
    })));
    const applied = applyShirtDarts(updated, operations, true);
    expect(applied.authoredDarts).toHaveLength(2);
    expect(applied.authoredDarts?.[1]?.left[0]).toEqual(opened[0]);
    expect(applied.authoredDarts?.[1]?.right[0]).toEqual(opened[1]);
    const dimensions = shirtPieceDimensions(updated.pieces[0]!);
    const resized = applyShirtPieceEdits(updated, { a: {
      name: 'A', widthMm: dimensions.widthMm * 1.5, heightMm: dimensions.heightMm * 1.5, moves: [],
    } });
    const resizedDart = applyShirtDarts(resized, operations, true).authoredDarts?.[1]!;
    expect(resizedDart.dart.widthMm).toBeCloseTo(operations[1]!.widthMm * 1.5, 6);

  });

  it('merges with another opening at the same pivot', () => {
    const targetFeet = [{ x: 210, y: 65 }, { x: 210, y: 95 }] as const;
    const result = rotateDartGeometry(base.pieces[0]!, feet, pivot, { opening: targetFeet },
      { fraction: 1, fixed: 'before' }, 'merge');
    const [a, b] = result.opening.map(({ pointMm }) => pointMm);
    expect(dist(a!, b!)).toBeGreaterThan(dist(...targetFeet));
    const inputArea = Math.abs(signedArea(outline)) - Math.abs(signedArea([...feet, pivot])) -
      Math.abs(signedArea([...targetFeet, pivot]));
    expect(Math.abs(signedArea(result.outline)) - Math.abs(signedArea([a!, b!, pivot]))).toBeCloseTo(inputArea, 8);
  });

  it('rejects unequal source legs and destinations inside the old opening', () => {
    expect(() => rotateDartGeometry(base.pieces[0]!, feet, { x: 75, y: 65 }, target,
      { fraction: 1, fixed: 'before' }, 'bad')).toThrow('equal legs');
    expect(() => rotateDartGeometry(base.pieces[0]!, feet, pivot, { x: 100, y: 0 },
      { fraction: 1, fixed: 'before' }, 'bad')).toThrow('clear of the original dart');
  });
});

it('preserves the original winding of imported clockwise contours', () => {
  const normal = base.pieces[0]!;
  const reverse = { ...normal, contours: [{ ...normal.contours[0], vertices: [...normal.contours[0].vertices].reverse() }] };
  const result = rotateDartGeometry(reverse, [feet[1], feet[0]], pivot, target,
    { fraction: 1, fixed: 'before' }, 'clockwise');
  expect(Math.sign(signedArea(result.outline))).toBe(-Math.sign(signedArea(outline)));
  const points = result.opening.map(({ pointMm }) => pointMm);
  expect(dist(points[0]!, pivot)).toBeCloseTo(dist(points[1]!, pivot), 8);
});

it('derives the pivot from existing darts whose sewn tips stop short of it', () => {
  const targetFeet = [{ x: 210, y: 65 }, { x: 210, y: 95 }] as const;
  const joint = intersectDartAxes(feet, { x: 100, y: 70 }, targetFeet, { x: 138, y: 80 });
  expect(joint).toEqual(pivot);
  const result = rotateDartGeometry(base.pieces[0]!, feet, joint, { opening: targetFeet },
    { fraction: 1, fixed: 'before' }, 'merge-at-crossing');
  expect(dist(result.opening[0].pointMm, result.opening[1].pointMm)).toBeGreaterThan(dist(...targetFeet));
});

it('makes the legs equal without changing their mouth or axial depth', () => {
  const balanced = equalDartTip(...feet, { x: 98, y: 80 });
  expect(balanced).toEqual(pivot);
  expect(dist(feet[0], balanced)).toBeCloseTo(dist(feet[1], balanced), 8);
  const result = rotate(1);
  expect(result.inIntake({ x: 100, y: 15 })).toBe(true);
  expect(result.inIntake({ x: 125, y: 15 })).toBe(false);
});
