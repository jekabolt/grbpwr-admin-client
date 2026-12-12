import { beforeAll, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import type { ShirtFixture } from './fixture';
import {
  evaluateShirtPom, evaluateShirtPomPin, makePomParts, moveShirtPom, moveShirtPomEndpoint, pomInsideAnchor, pomInternalAnchor, pomOutlineAnchor, pomSizes, shirtPomsSchema,
} from './points-of-measure';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';
import { applyShirtDrawnMarks } from './pattern-marks';
import { shirtTechPackData } from './tech-pack-data';
import { applyWorkspacePattern } from './workspace-pieces';

const box = [{ x: 0, y: 0 }, { x: 180, y: 0 }, { x: 180, y: 110 }, { x: 0, y: 110 }];
let fixture: ShirtFixture;

beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000095', name: 'POM QA', size: 'M',
  });
  fixture = applyWorkspacePattern(draft, { removed: [], pieces: [
    { id: 'body', name: 'Body', outline: box, grades: { L: box.map(({ x, y }) => ({ x: x * 1.1 + 8, y: y * 1.2 - 15 })) } },
    { id: 'panel', name: 'Panel', outline: box.map(({ x, y }) => ({ x: x + 500, y })) },
  ] });
});

it('measures a physical course across two pieces and excludes the table gap', () => {
  const [a, b] = fixture.pieces;
  const points = [
    pomOutlineAnchor(fixture, a!, 'cut', box[0]!), pomOutlineAnchor(fixture, a!, 'cut', box[1]!),
    pomOutlineAnchor(fixture, b!, 'cut', { x: 500, y: 0 }),
    pomOutlineAnchor(fixture, b!, 'cut', { x: 680, y: 0 }),
  ];
  const parts = makePomParts(fixture, points, 'along', false);
  const measure = evaluateShirtPom(fixture, { parts }, 'M')!;
  expect(measure.mm).toBeCloseTo(360, 6);
  expect(measure.segments.map(({ pieceId }) => pieceId)).toEqual(['body', 'panel']);
  expect(evaluateShirtPom(fixture, { parts }, 'L')).toBeUndefined();
});

it('measures the correct graded edge and supports measuring a complete outline', () => {
  const [piece] = fixture.pieces;
  const a = pomOutlineAnchor(fixture, piece!, 'cut', { x: 36, y: 0 });
  const b = pomOutlineAnchor(fixture, piece!, 'cut', { x: 144, y: 0 });
  const parts = makePomParts(fixture, [a, b], 'along', false);
  expect(evaluateShirtPom(fixture, { parts }, 'M')?.mm).toBeCloseTo(108, 6);
  expect(evaluateShirtPom(fixture, { parts }, 'L')?.mm).toBeCloseTo(118.8, 4);
  const perimeter = makePomParts(fixture, [a, a], 'along', true);
  expect(evaluateShirtPom(fixture, { parts: perimeter }, 'M')?.mm).toBeCloseTo(580, 7);
  expect(pomSizes(fixture)).toEqual(['M', 'L']);
});

it('uses a horizontal projection and stores production notes and tolerances in the Techpack', () => {
  const piece = fixture.pieces[0]!;
  const points = [pomInsideAnchor(piece, { x: 20, y: 20 }), pomInsideAnchor(piece, { x: 100, y: 80 })];
  const parts = makePomParts(fixture, points, 'horizontal', false);
  const poms = shirtPomsSchema.parse([{
    id: 'qa', name: 'Chest width', code: 'C-01', parts, fullRound: true,
    lowerMm: 3, upperMm: 5, qc: true, instructions: 'Lay the garment flat.',
  }]);
  const data = shirtTechPackData(fixture, { placements: [], pointsOfMeasure: poms }, 'mm');
  expect(data.poms[0]!.values[0]).toBe(160);
  expect(data.poms[0]!.pom.instructions).toBe('Lay the garment flat.');
  expect(data.poms[0]!.pom.lowerMm).toBe(3);
  expect(data.poms[0]!.pom.upperMm).toBe(5);
});

it('stores and measures an internal drawn route', () => {
  const withLine = applyShirtDrawnMarks(fixture, [{
    id: 'line-qa', pieceId: 'body', mode: 'line',
    points: [{ x: 0.1, y: 0.2 }, { x: 0.3, y: 0.6 }, { x: 0.8, y: 0.6 }],
  }]);
  const a = pomInternalAnchor(withLine, 'body', 'line-qa', { x: 18, y: 22 })!;
  const b = pomInternalAnchor(withLine, 'body', 'line-qa', { x: 144, y: 66 })!;
  const parts = makePomParts(withLine, [a, b], 'along', false);
  expect(evaluateShirtPom(withLine, { parts }, 'M')?.mm).toBeCloseTo(Math.hypot(36, 44) + 90, 6);
  expect(evaluateShirtPom(fixture, { parts }, 'M')).toBeUndefined();
});

it('saves the actual endpoints on a generated offset cutting line', () => {
  const shape = fixture.pieces[0]!;
  const adjusted = applyShirtPieceEdits(fixture, { body: {
    name: 'Body', ...shirtPieceDimensions(shape), moves: [], allowanceMm: 10,
  } });
  const a = pomOutlineAnchor(adjusted, shape, 'cut', { x: -10, y: -10 });
  const b = pomOutlineAnchor(adjusted, shape, 'cut', { x: 190, y: -10 });
  const parts = makePomParts(adjusted, [a, b], 'along', false);
  const result = evaluateShirtPom(adjusted, { parts }, 'M')!;
  expect(result.mm).toBeCloseTo(200, 6);
  expect(result.segments[0]!.points[0]).toEqual({ x: -10, y: -10 });
  expect(result.segments[0]!.points.at(-1)).toEqual({ x: 190, y: -10 });
});

it('makes a reading unavailable when a free anchor leaves the fabric after an outline edit', () => {
  const shape = fixture.pieces[0]!;
  const points = [pomInsideAnchor(shape, { x: 10, y: 15 }), pomInsideAnchor(shape, { x: 120, y: 75 })];
  const parts = makePomParts(fixture, points, 'straight', false);
  const updated = applyShirtPieceEdits(fixture, { body: {
    name: 'Body', ...shirtPieceDimensions(shape), moves: [{ vertexId: 'body:cut:0', dx: 54, dy: 39, radius: 136 }],
  } });
  expect(evaluateShirtPom(fixture, { parts }, 'M')?.mm).toBeCloseTo(Math.hypot(110, 60), 6);
  expect(evaluateShirtPom(updated, { parts }, 'M')).toBeUndefined();
});

it('moves a pattern measurement without overwriting its spec or tolerance', () => {
  const piece = fixture.pieces[0]!;
  const a = pomInsideAnchor(piece, { x: 20, y: 30 });
  const b = pomInsideAnchor(piece, { x: 120, y: 30 });
  const [pom] = shirtPomsSchema.parse([{
    id: 'translated', name: 'Width', code: 'A', parts: [{ mode: 'horizontal', a, b }],
    specMm: { M: 112 }, lowerMm: 5, upperMm: 6,
  }]);
  const next = moveShirtPom(fixture, pom, piece.pieceId, { x: 10, y: 18 })!;
  expect(evaluateShirtPom(fixture, next, 'M')?.segments[0].points).toEqual([{ x: 30, y: 48 }, { x: 130, y: 48 }]);
  expect(next.specMm).toEqual(pom.specMm);
  expect(next.lowerMm).toBe(5);
  expect(next.upperMm).toBe(6);
  expect(moveShirtPom(fixture, pom, piece.pieceId, { x: 0, y: 300 })).toBeUndefined();
});

it('moves a shared endpoint without breaking the joined segments or changing the spec', () => {
  const piece = fixture.pieces[0]!;
  const anchors = [{ x: 20, y: 30 }, { x: 75, y: 30 }, { x: 130, y: 30 }]
    .map((point) => pomInsideAnchor(piece, point));
  const parts = makePomParts(fixture, anchors, 'straight', false);
  const [pom] = shirtPomsSchema.parse([{
    id: 'joined', name: 'Joined measurement', code: 'A', parts, specMm: { M: 110 },
  }]);
  const next = moveShirtPomEndpoint(fixture, pom, 0, 'b', { x: 75, y: 50 })!;
  const original = evaluateShirtPom(fixture, pom, 'M')!.segments;
  const segments = evaluateShirtPom(fixture, next, 'M')!.segments;
  const joint = segments[0].points[1];
  expect(segments[0].points[0]).toEqual(original[0].points[0]);
  expect(joint.x).toBeCloseTo(75, 6);
  expect(joint.y).toBeCloseTo(50, 6);
  expect(segments[1].points[0]).toEqual(joint);
  expect(segments[1].points[1]).toEqual(original[1].points[1]);
  expect(next.specMm).toEqual(pom.specMm);
  expect(moveShirtPomEndpoint(fixture, pom, 0, 'b', { x: 75, y: 500 })).toBeUndefined();
});

it('keeps an adjusted along-line endpoint on its original outline', () => {
  const piece = fixture.pieces[0]!;
  const anchors = [{ x: 20, y: 0 }, { x: 80, y: 0 }]
    .map((point) => pomOutlineAnchor(fixture, piece, 'cut', point));
  const [pom] = shirtPomsSchema.parse([{
    id: 'along', name: 'Along the cut', code: 'B', parts: makePomParts(fixture, anchors, 'along', false),
  }]);
  const next = moveShirtPomEndpoint(fixture, pom, 0, 'b', { x: 115, y: 6 })!;
  const reading = evaluateShirtPom(fixture, next, 'M')!;
  expect(reading.mm).toBeCloseTo(95, 6);
  expect(reading.segments[0].points.at(-1)?.y).toBeCloseTo(0, 6);
  expect(next.parts[0].b.kind).toBe('outline');
});

it('moves a note or point to the requested point on its panel', () => {
  const piece = fixture.pieces[0]!;
  const [pom] = shirtPomsSchema.parse([{
    id: 'point', name: 'Contact point', code: 'B', parts: [],
    pin: pomInsideAnchor(piece, { x: 50, y: 40 }),
  }]);
  const next = moveShirtPom(fixture, pom, piece.pieceId, { x: 20, y: 10 })!;
  expect(evaluateShirtPomPin(fixture, next.pin!, 'M')).toEqual({ x: 70, y: 50 });
});

it('keeps linear specifications stable when the display sample size changes', () => {
  const [pom] = shirtPomsSchema.parse([{
    id: 'spec-qa', name: 'Chest width', code: 'A', parts: [], manual: true,
    specMm: { M: 535 }, grade: { type: 'linear', stepMm: 20, baseSize: 'M' },
  }]);
  const data = (sampleSize: string) => shirtTechPackData(fixture, {
    placements: [], pointsOfMeasure: [pom], measurementSpec: { extraSizes: ['S'], sampleSize },
  }, 'mm');
  expect(data('M').poms[0].values).toEqual([515, 535, 555]);
  expect(data('S').poms[0].values).toEqual([515, 535, 555]);
  expect(data('S').sampleSize).toBe('S');
});
