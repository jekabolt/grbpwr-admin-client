import { reverseNodes, sampleNodes, splitNodes, recoverPath } from './desk-path';
import { workspacePatternSchema } from './workspace-pieces';
import { describe, it, expect } from 'vitest';
import { dist, pointAt, project } from 'lib/grade-map/geom';
import { lineCrossings } from './drawing-snap';
import {
  internalReplacement,
  cutForNotch,
  linePath,
  midpointSnap,
  guideAt,
  bendPath,
  bendCubic,
  shapeStations,
  sectionOf,
  freehand,
  throughKnots,
  penPath,
  holdLength,
  type ShapeEdit,
} from './hand-geometry';
import { readShirtDraftProject } from './draft-project';
import { applyWorkspacePattern, assertPatternOutline } from './workspace-pieces';
import { shirtPieceDimensions, applyShirtPieceEdits } from './piece-edits';
import { stitchPiece } from './contour-stitch';
import { insertContourStations } from './contour-insert';
import { pairedBend, pairedNotch, pairedRun, verifyHandPair } from './hand-pair';
import { applyShirtCustomSeams } from './sewing';
import { planSeamWalk } from './seam-walk';
import { notchNear } from './notch-mark-tool';
import { applyShirtDrawnMarks } from './pattern-marks';
import { checkHandGrade } from './hand-grades';

const a = { x: 0, y: 0 },
  b = { x: 100, y: 0 },
  middle = { x: 50, y: 0 };
const path = linePath([a, middle, b]);
const stations = path.pts.map((pointMm, i) => ({ pointMm, vertexId: 'v' + i }));
function operation(lo = 0, hi = 100): ShapeEdit {
  return {
    kind: 'reshape',
    sewing: true,
    start: 'v0',
    end: 'v2',
    lo,
    hi,
    seed: crypto.randomUUID(),
    points: bendPath(sectionOf(path, lo, hi), (hi - lo) / 2, 7),
  };
}
describe('hand construction', () => {
  it('returns to the requested 60 mm station under a tapered allowance', () => {
    const cut = [
      { x: -5, y: -4 },
      { x: 105, y: -20 },
      { x: 105, y: 100 },
      { x: -5, y: 100 },
    ];
    const mark = cutForNotch(path, 60, cut);
    expect(mark.x).toBeCloseTo(60, 1);
    expect(mark.y).toBeLessThan(-10);
    expect(project(path, mark).s).toBeCloseTo(60, 1);
  });

  it('bends an authored cubic without replacing its material points or losing the grip', () => {
    const pts = Array.from({ length: 17 }, (_, i) => ({ x: i * 6, y: 0 }));
    const source = linePath(pts);
    const moved = bendCubic(source, 24, 4);
    expect(moved[4]!.y).toBeCloseTo(-4);
    expect(moved[0]).toEqual(pts[0]);
    expect(moved.at(-1)).toEqual(pts.at(-1));
    const shape = shapeStations(
      pts.map((pointMm, i) => ({ pointMm, vertexId: 'v' + i })),
      { ...operation(), end: 'v16', hi: 96, points: moved, nativeBend: true },
    );
    expect(shape.extra).toEqual([]);
    expect(shape.targets.size).toBe(15);
  });

  it('only reuses lines whose ends can both be seated on the selected run', () => {
    const inner = { x: 54, y: 9 };
    const line = [{ x: 80, y: 0.2 }, inner, { x: 10, y: 0 }];
    expect(internalReplacement(path, line)).toEqual({
      lo: 10,
      hi: 80,
      line: [{ x: 10, y: 0 }, inner, { x: 80, y: 0 }],
    });
    expect(internalReplacement(path, [a, inner])).toBeUndefined();
    expect(line[0]?.y).toBe(0.2);
  });
  it('keeps a short pen corner close to a pin', () => {
    const tip = { x: 0.6, y: 1.75 };
    const cuts = shapeStations(stations, {
      ...operation(),
      points: [a, tip, { x: 1.2, y: 0 }, b],
    }).extra;
    expect(cuts.some((c) => dist(c.to, tip) < 0.001)).toBe(true);
  });
  it('snaps at crossings without mistaking parallel segments or endpoints for crossings', () => {
    const paths = [
      [a, b],
      [
        { x: 50, y: -2 },
        { x: 50, y: 2 },
      ],
      [a, { x: 0, y: 8 }],
    ].map((points) => ({ points, closed: false }));
    expect(lineCrossings(paths)).toEqual([middle]);
  });

  it('holds a midpoint through jitter and releases it in screen pixels', () => {
    expect(midpointSnap(58, 100, 1, false)).toBe(50);
    expect(midpointSnap(62, 100, 1, false)).toBe(62);
    expect(midpointSnap(62, 100, 1, true)).toBe(50);
    expect(midpointSnap(62, 100, 0.5, true)).toBe(62);
  });
  it('prioritises a marked crossing, then tangent and perpendicular', () => {
    const intersection = { at: { x: 52, y: 2 }, key: 'cross', label: 'Intersection' };
    expect(guideAt(middle, 1, undefined, [middle], a, b, [intersection])).toEqual(intersection);
    expect(guideAt({ x: 52, y: 2 }, 1, undefined, [a], a, b)?.label).toBe('Tangent');
    expect(guideAt({ x: 2, y: 52 }, 1, undefined, [a], a, b)?.label).toBe('Perpendicular');
    expect(guideAt({ x: 11, y: 52 }, 1, 'Perpendicular', [a], a, b)?.at).toEqual({ x: 0, y: 52 });
  });
  it('preserves both pins and the grabbed normal displacement', () => {
    const arc = linePath(bendPath(path, 25, -5));
    expect(arc.pts[0]).toEqual(a);
    expect(arc.pts.at(-1)).toEqual(b);
    expect(project(arc, { x: 25, y: 5 }).d).toBeCloseTo(0);
    expect(arc.total).toBeGreaterThan(100);
  });
  it('subdivides only inside the pinned interval and rejects stale pins', () => {
    const op = operation(20, 80);
    const { targets, extra } = shapeStations(stations, op);
    expect([...targets.keys()]).toEqual(['v1']);
    expect(targets.get('v1')!.y).toBeCloseTo(-7);
    expect(extra.length).toBeGreaterThan(2);
    expect(extra.every((p) => p.to.x >= 20 && p.to.x <= 80)).toBe(true);
    expect(() => shapeStations(stations, { ...op, lo: 21 })).toThrow(/pins/);
    expect(() => shapeStations(stations, { ...op, keepLength: true })).toThrow(/length/);
  });
  it('supports wrapping runs and stable identifiers', () => {
    const op = operation();
    expect(shapeStations([stations[2]!, ...stations.slice(0, 2)], op)).toEqual(
      shapeStations(stations, op),
    );
  });
  it('fits a noisy stroke with sparse knots and reports the measured error', () => {
    const points = Array.from({ length: 301 }, (_, i) => ({
      x: i / 3,
      y: 9 * Math.sin((i * Math.PI) / 300) + 0.06 * Math.sin(i),
    }));
    const stroke = freehand(points, 0.4);
    expect(stroke.knots.length).toBeLessThan(20);
    expect(stroke.line[0]).toEqual(points[0]);
    expect(stroke.line.at(-1)).toEqual(points.at(-1));
    expect(stroke.deviation).toBeLessThan(1);
  });
  it('keeps explicit handles and separates taps from smooth knots', () => {
    const nodes = [a, { x: 30, y: 8 }, b];
    expect(penPath(nodes, false)).toEqual(nodes);
    expect(penPath(nodes, true).length).toBeGreaterThan(3);
    expect(throughKnots([a, { ...middle, tangent: b }, b])[1]!.tangent).toEqual(b);
  });
  it('solves a feasible length lock and rejects an impossible straightening', () => {
    const original = linePath(bendPath(path, 50, 12));
    const kept = holdLength(
      bendPath(original, original.total / 2, -1),
      original,
      original.total / 2,
    );
    expect(linePath(kept).total).toBeCloseTo(original.total, 1);
    expect(() => holdLength(bendPath(path, 50, 8), path, 50)).toThrow(/length/);
  });
});
const rect = (w: number, h: number, inset = 0) => [
  { x: inset, y: inset },
  { x: w - inset, y: inset },
  { x: w - inset, y: h - inset },
  { x: inset, y: h - inset },
];
async function sample(sew = true) {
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
      outline: rect(120, 200),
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
describe('hand edits on material', () => {
  it('keeps independent handles when reversing and subdividing', () => {
    const nodes = [
      { ...a, outgoing: { x: 12, y: 15 } },
      { ...b, incoming: { x: 26, y: -32 } },
    ];
    const path = linePath(sampleNodes(nodes));
    const reverse = linePath(sampleNodes(reverseNodes(nodes)));
    const split = linePath(sampleNodes(splitNodes(nodes, 0, 0.42)));
    expect(split.total).toBeCloseTo(path.total, 1);
    expect(reverse.total).toBeCloseTo(path.total, 6);
    for (const q of path.pts) expect(project(split, q).d).toBeLessThan(0.09);
  });
  it('reopens editable stitch pins after JSON and refuses stale or forged controls', async () => {
    const { source, base, piece, state } = await sample();
    const stitch = stitchPiece(base, piece)!;
    const ring = stitch.contours[0].vertices;
    const path = linePath(ring.slice(1, 3).map((v) => v.pointMm));
    const mid = pointAt(path, 90);
    const nodes = [
      pointAt(path, 15),
      { ...mid, x: mid.x + 5, incoming: { x: 0, y: 20 }, outgoing: { x: 0, y: 31 } },
      pointAt(path, 160),
    ];
    const op = {
      ...operation(),
      start: ring[1]!.vertexId,
      end: ring[2]!.vertexId,
      lo: 15,
      hi: 160,
      nodes,
      points: sampleNodes(nodes),
    };
    const edit = { name: 'a', ...shirtPieceDimensions(piece), moves: [] };
    const result = insertContourStations(source, base, state, stitch, edit, 1, op, true, op.seed);
    const saved = workspacePatternSchema.parse(JSON.parse(JSON.stringify(result.nextState)));
    const next = applyShirtPieceEdits(applyWorkspacePattern(source, saved), { a: result.edit });
    const shown = stitchPiece(next, next.pieces[0]!)!.contours[0].vertices;
    const restored = recoverPath(saved.editablePaths![0]!, shown);
    expect(restored?.nodes[1]).toEqual(nodes[1]);
    expect(restored?.lo).toBeCloseTo(15, 2);
    expect(recoverPath(saved.editablePaths![0]!, ring)).toBeUndefined();
    expect(() =>
      insertContourStations(
        source,
        base,
        state,
        stitch,
        edit,
        1,
        { ...op, nodes: [nodes[0]!, nodes[2]!] },
        true,
        op.seed,
      ),
    ).toThrow(/controls/);
  });
  it('adds allowance supports on sparse stitch edges without writing other sizes', async () => {
    const { source, base, piece, state } = await sample();
    const stitch = stitchPiece(base, piece)!;
    const ring = stitch.contours[0].vertices;
    const path = linePath(ring.slice(1, 3).map((v) => v.pointMm));
    const op = {
      ...operation(),
      start: ring[1]!.vertexId,
      end: ring[2]!.vertexId,
      hi: path.total,
      points: bendPath(path, path.total / 2, 4),
    };
    const edit = { name: 'a', ...shirtPieceDimensions(piece), moves: [] };
    const result = insertContourStations(source, base, state, stitch, edit, 1, op, true, op.seed);
    const next = applyShirtPieceEdits(applyWorkspacePattern(source, result.nextState), {
      a: result.edit,
    });
    const cut = next.pieces[0]!,
      inner = stitchPiece(next, cut)!;
    expect(cut.contours[0].vertices.length).toBeGreaterThan(4);
    expect(inner.contours[0].vertices.length).toBeGreaterThan(4);
    const outer = cut.contours[0].vertices.map((v) => v.pointMm);
    assertPatternOutline(outer);
    const center = pointAt(linePath(op.points), linePath(op.points).total / 2);
    expect(project(linePath(outer), center).d).toBeCloseTo(10, 0);
    expect(next.gradeContours.get('a')?.get('L')).toEqual(base.gradeContours.get('a')?.get('L'));
  });
  it('walks reversed seams, verifies both new marks and refuses a missing partner', async () => {
    const { fixture } = await sample(false);
    const walk = planSeamWalk(fixture, fixture.seams[0]!);
    if (walk.status !== 'ready') throw new Error(walk.message);
    const step = pairedNotch(walk, 0.25, 'side');
    const marks = step.pair.map((s) => {
      if (s.operation.kind !== 'notch') throw new Error();
      return {
        ...notchNear(fixture.pieces.find((p) => p.pieceId === s.pieceId)!, s.operation.at)!,
        id: s.operation.id,
      };
    });
    expect(marks[0]!.edgeFraction).toBeCloseTo(0.25);
    expect(marks[1]!.edgeFraction).toBeCloseTo(0.75);
    expect(() => verifyHandPair(fixture, applyShirtDrawnMarks(fixture, marks), step)).not.toThrow();
    expect(() => verifyHandPair(fixture, fixture, step)).toThrow();
    expect(() => pairedNotch(walk, 0, 'side')).toThrow();
    expect(() =>
      pairedNotch(
        { ...walk, sections: walk.sections.map((s) => ({ ...s, easeMm: 2 })) },
        0.5,
        'side',
      ),
    ).toThrow(/ease/);
    expect(() => pairedNotch({ ...walk, staleEase: true }, 0.5, 'side')).toThrow();
  });
  it('maps joint pulls through the sewing direction', async () => {
    const { fixture } = await sample(false);
    const pair = pairedRun(fixture, 'side', 'a')!;
    expect(pair.map(0)).toBeCloseTo(pair.a.path.total);
    expect(pair.inverse(pair.map(22))).toBeCloseTo(22);
    const short = sectionOf(pair.a.path, 10, 40);
    const local = pairedBend(pair, {
      ...operation(10, 40),
      sewing: false,
      start: pair.a.start,
      end: pair.a.end,
      points: bendPath(short, 15, 4),
    }).pair[1].operation;
    if (local.kind !== 'reshape') throw new Error();
    expect(local.lo).toBeCloseTo(160);
    expect(local.hi).toBeCloseTo(190);
    const op = {
      ...operation(),
      sewing: false,
      start: pair.a.start,
      end: pair.a.end,
      hi: pair.a.path.total,
      points: bendPath(pair.a.path, 50, 3),
    };
    const step = pairedBend(pair, op),
      second = step.pair[1].operation;
    if (second.kind !== 'reshape') throw new Error();
    expect(dist(second.points[96]!, pointAt(pair.b.path, 150))).toBeCloseTo(3, 1);
  });
  it('reports inversion against a saved size without copying edits', async () => {
    const { source, state, base } = await sample(false);
    const resize = (w: number) =>
      applyWorkspacePattern(source, {
        ...state,
        pieces: state.pieces.map((p) => ({ ...p, outline: rect(w, 200) })),
      });
    const grade = resize(125);
    const rows = checkHandGrade(base, resize(135), grade, new Set(['a']), { unit: 'mm', limit: 3 });
    expect(rows.warnings.join(' ')).toContain('size order changed');
  });
  it('checks construction per size, never claims a missing piece passed', async () => {
    const { fixture } = await sample(false);
    const rows = checkHandGrade(fixture, fixture, fixture, new Set(['a', 'unknown']), {
      unit: 'mm',
      limit: 3,
    });
    expect(rows.count).toBe(1);
    expect(rows.warnings.join(' ')).toContain('unknown');
  });
});
