import { describe, it, expect } from 'vitest';
import { dist } from 'lib/grade-map/geom';
import { prepareWalk, alignSeam, initialAlignment } from './desk-align';
import {
  readWatch,
  measurePart,
  locateMeasure,
  stationAnchor,
  anchorPoint,
  previewRing,
  type MeasurePart,
} from './desk-measures';
import { readShirtDraftProject } from './draft-project';
import { applyWorkspacePattern } from './workspace-pieces';
import { applyShirtCustomSeams } from './sewing';
import { pairedNotch } from './hand-pair';
import { notchNear } from './notch-mark-tool';
import { applyShirtDrawnMarks } from './pattern-marks';
const rect = (w: number, h: number, inset = 0) => [
  { x: inset, y: inset },
  { x: w - inset, y: inset },
  { x: w - inset, y: h - inset },
  { x: inset, y: h - inset },
];
async function sample(sew = true, skew = 0) {
  const { fixture: source } = await readShirtDraftProject({
    kind: 'draft',
    id: crypto.randomUUID(),
    name: 'Hand QA',
    size: 'M',
  });
  const state = {
    removed: [],
    pieces: ['a', 'b'].map((id, i) => ({
      id,
      name: id,
      sourceCenterMm: { x: 60 + 200 * i, y: 100 },
      outline: rect(120, 200).map((p, j) => (i === 0 && j === 0 ? { ...p, y: p.y + skew } : p)),
      sewing: sew ? rect(120, 200, 10) : undefined,
      grades: { L: rect(130, 210) },
    })),
  };
  const base = applyWorkspacePattern(source, state),
    piece = base.pieces[0]!;
  const edge = (pieceId: string) => ({ pieceId, from: pieceId + ':cut:1', to: pieceId + ':cut:2' });
  const fixture = applyShirtCustomSeams(base, [
    {
      id: 'side',
      name: 'Side',
      direction: 'reversed',
      notchSections: true,
      a: edge('a'),
      b: edge('b'),
    },
  ]);
  return { source, base, piece, state, fixture };
}
const ring = rect(120, 200).map((pointMm, i) => ({ pointMm, vertexId: String(i) }));
const part: MeasurePart = {
  pieceId: 'a',
  sewing: false,
  mode: 'distance',
  a: stationAnchor('3'),
  b: stationAnchor('1'),
};
describe('pinned dimensions', () => {
  it('distinguishes a chord, a rise, a horizontal and a wrap-around walk', () => {
    expect(measurePart(ring, part)?.mm).toBeCloseTo(Math.hypot(200, 120));
    expect(measurePart(ring, { ...part, mode: 'depth' })?.mm).toBe(200);
    expect(measurePart(ring, { ...part, mode: 'horizontal' })?.mm).toBe(120);
    const along = { ...part, mode: 'along' as const, b: stationAnchor('0') };
    expect(measurePart(ring, along)?.mm).toBe(200);
    expect(measurePart(ring, { ...along, reverse: true })?.mm).toBe(440);
  });
  it('refuses an ambiguous width and a missing anchor', () => {
    const width = { ...part, mode: 'width' as const, level: 100 };
    expect(measurePart(ring, width)?.mm).toBe(120);
    const u = ring.slice(0, 3).concat(
      [
        { x: 80, y: 200 },
        { x: 80, y: 20 },
        { x: 20, y: 20 },
        { x: 20, y: 200 },
      ].map((pointMm, i) => ({ pointMm, vertexId: 'in' + i })),
      ring.slice(-1),
    );
    expect(measurePart(u, width)).toBeUndefined();
    expect(measurePart(u, { ...width, level: 10 })?.mm).toBe(120);
    expect(measurePart(ring.slice(0, 3), part)).toBeUndefined();
  });
  it('keeps fractional anchors through a subdivided curve and closing edge', () => {
    const key = locateMeasure(ring, { x: 60, y: 1 }, 1, new Set())!;
    expect(anchorPoint(ring, locateMeasure(ring, { x: 0, y: 50 }, 1, new Set())!)).toEqual({
      x: 0,
      y: 50,
    });
    const next = previewRing(ring, '0', '1', 0, 120, [
      { x: 0, y: 0 },
      { x: 60, y: 10 },
      { x: 120, y: 0 },
    ])!;
    expect(anchorPoint(next, key)?.y).toBeCloseTo(10);
    expect(measurePart(next, { ...part, mode: 'along', a: stationAnchor('0') })?.mm).toBeCloseTo(
      2 * Math.hypot(60, 10),
    );
  });
  it('sums linked pieces, updates one side and rejects partial results', async () => {
    const { fixture } = await sample(false);
    const watch = {
      id: 'both',
      parts: ['a', 'b'].map((pieceId) => ({
        ...part,
        pieceId,
        a: stationAnchor(pieceId + ':cut:0'),
        b: stationAnchor(pieceId + ':cut:1'),
      })),
    };
    expect(readWatch(fixture, watch, [])?.mm).toBeCloseTo(240);
    expect(
      readWatch(fixture, watch, [], {
        pieceId: 'a',
        sewing: false,
        vertices: ring.map((v) => ({
          ...v,
          vertexId: 'a:cut:' + v.vertexId,
          pointMm: { ...v.pointMm, x: v.pointMm.x * 2 },
        })),
      })?.mm,
    ).toBeCloseTo(360);
    expect(
      readWatch(fixture, watch, [], { pieceId: 'b', sewing: false, vertices: [] }),
    ).toBeUndefined();
  });
});
describe('same-table seam walk', () => {
  it('keeps a common pivot under reflection, rotation and switching piece', async () => {
    const { fixture } = await sample(false);
    const plan = prepareWalk(fixture, 'side');
    if (plan.status !== 'ready') throw Error(plan.message);
    for (const active of ['a', 'b'])
      for (const mirror of [false, true])
        for (const turn of [-90, 0, 180]) {
          const v = alignSeam(fixture, 'side', plan, active, { mirror, turn, progress: 0.4 });
          expect(dist(v.fixed.at, v.transform.movePoint(v.other.at))).toBeLessThan(0.0001);
          expect(v.residual).toBeCloseTo(0);
        }
    const start = alignSeam(fixture, 'side', plan, 'a', initialAlignment);
    expect(start.joint?.gapDegrees).toBeCloseTo(0);
    expect(() =>
      alignSeam(fixture, 'side', plan, 'a', { ...initialAlignment, stop: 'missing' }),
    ).toThrow(/Notch/);
    expect(prepareWalk(fixture, 'missing').status).toBe('blocked');
  });
  it('detects an angled hem even when the sewing lengths match', async () => {
    const { fixture } = await sample(false, 12);
    const plan = prepareWalk(fixture, 'side');
    if (plan.status !== 'ready') throw Error(plan.message);
    const here = alignSeam(fixture, 'side', plan, 'a', initialAlignment);
    expect(here.joint?.gapDegrees).toBeCloseTo((Math.atan(0.1) * 180) / Math.PI, 1);
    expect(
      alignSeam(fixture, 'side', plan, 'a', { ...initialAlignment, stop: 'end' }).residual,
    ).toBeCloseTo(0);
  });
  it('accumulates only the length beyond the planned ease, flagging stale ease', async () => {
    const { fixture } = await sample(false);
    const plan = prepareWalk(
      { ...fixture, seams: fixture.seams.map((s) => ({ ...s, plannedRatio: 1.04 })) },
      'side',
    );
    if (plan.status !== 'ready') throw Error(plan.message);
    const half = { progress: 0.5, mirror: false, turn: 0 };
    const here = alignSeam(fixture, 'side', plan, 'b', half);
    expect(here.residual).toBeCloseTo(4);
    expect(here.longer).toBe('a');
    expect(
      alignSeam(fixture, 'side', { ...plan, staleEase: true }, 'a', half).residual,
    ).toBeUndefined();
  });
  it('tracks corresponding notches in sewing order rather than perimeter order', async () => {
    const { fixture } = await sample(false);
    const walk = prepareWalk(fixture, 'side');
    if (walk.status !== 'ready') throw Error(walk.message);
    const marks = pairedNotch(walk, 0.25, 'side').pair.map((s) => {
      if (s.operation.kind !== 'notch') throw Error();
      return {
        ...notchNear(fixture.pieces.find((p) => p.pieceId === s.pieceId)!, s.operation.at)!,
        id: s.operation.id,
      };
    });
    const next = applyShirtDrawnMarks(fixture, marks);
    const plan = prepareWalk(next, 'side');
    if (plan.status !== 'ready') throw Error(plan.message);
    const aligned = alignSeam(next, 'side', plan, 'b', {
      ...initialAlignment,
      stop: plan.stops[1]!.landmark,
    });
    expect(aligned.progress).toBeCloseTo(0.25);
    expect(alignSeam(next, 'side', plan, 'a', { ...initialAlignment, stop: 'end' }).progress).toBe(
      1,
    );
    expect(() =>
      alignSeam(fixture, 'side', walk, 'b', { ...initialAlignment, stop: plan.stops[1]!.landmark }),
    ).toThrow(/Notch/);
    expect(aligned.joint).toBeUndefined();
    expect(dist(aligned.fixed.at, plan.stops[1]!.notch!.b.point)).toBeLessThan(0.01);
  });
});
