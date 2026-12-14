import { dist, mod, pathOf, pointAt, project, type Path } from 'lib/grade-map/geom';
import { PATIMPORT } from 'lib/pattern-import/types';
import { savedClothFolds } from './cloth-fold';
import { pairShirtPatternSeam, useFittingNotches } from './fashioncraft-pattern-seams';
import { registeredSurfaceStitches } from './sheet-surfaces';
import { reflect } from 'lib/folds/folded';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { seamSpacingMm } from './folded-seam';
import type { SewingPathStation } from './pair-sewing-paths';
import { seamChains } from './seam-chain';
import { shirtStitchingContour } from './sewing';

// The card may already specify both edges of a turn. In that case
// there are two editable rows, not a mirrored copy of one row. Check
// each actual stitch against its partner before reporting a shared row.
export function checkFoldedEdges(fit: ShirtFixture, selected: string) {
  const sheets = fit.sheetLayers;
  const join = sheets?.foldedEdges?.find((e) => selected === e.seamId || selected === e.secondId);
  if (!sheets?.card || !join) return;
  const { pieceId, seamId, secondId } = join;
  const { operations } = sheets.card;
  const step = (key: string) => {
    const ops = operations.filter((op) => op.seamKeys?.includes(key));
    return ops.length === 1 ? ops[0]!.operationNumber : undefined;
  };
  const operation = step(seamId);
  const a = fit.seams.find((s) => s.id === seamId),
    b = fit.seams.find((s) => s.id === secondId);
  const base = { pieceId, operation };
  if (!a || !b) return { ...base, status: 'missing' as const };
  const check = { ...base, status: 'check' as const };
  if (operation === undefined) return check;
  try {
    const marks =
      fit.authoredPatternMarks?.filter((m) => m.pieceId === pieceId && !m.skipFitting) ?? [];
    const turns = savedClothFolds(fit, marks);
    const turn = turns[0];
    if (
      turns.length !== 1 ||
      !turn?.fold.beforeSewing ||
      !turn.fold.preFold ||
      turn.fold.angle !== 180 ||
      turn.path.length !== 2 ||
      !operations.some((op) => op.foldKeys?.includes(turn.id) && op.operationNumber < operation)
    )
      return check;
    const run = (s: ShirtSeam) => {
      if (s.zipper || s.stitchOn !== 'sewing' || s.sideATail?.length || s.sideBTail?.length) return;
      const plan = pairShirtPatternSeam(fit, s, seamSpacingMm, 'sewing', useFittingNotches(fit, s));
      if (plan.status !== 'matched') return;
      return plan.pairs.map(({ a, b }) =>
        a.pieceId === pieceId ? { fold: a, mate: b } : { fold: b, mate: a },
      );
    };
    const first = run(a),
      other = run(b);
    if (!first || !other || first.length < 2 || first.length !== other.length) return check;
    const xy = (p: ShirtPoint): [number, number] => [p.x, p.y];
    if (dist(turn.path[0]!, turn.path[1]!) <= PATIMPORT.snapMm) return check;
    const axis = turn.path.map(xy);
    const near = (p: ShirtPoint, q: ShirtPoint) => dist(p, q) <= PATIMPORT.snapMm;
    const axisPath = pathOf(turn.path, false);
    if (!axisPath || !first.some((p) => project(axisPath, p.fold.pointMm).d > PATIMPORT.snapMm))
      return check;
    const matches = (reverse: boolean) =>
      first.every(({ fold, mate }, i) => {
        const pair = other[reverse ? other.length - 1 - i : i]!;
        if (
          fold.pieceId !== pieceId ||
          pair.fold.pieceId !== pieceId ||
          mate.pieceId === pieceId ||
          mate.pieceId !== pair.mate.pieceId ||
          !near(mate.pointMm, pair.mate.pointMm)
        )
          return false;
        const [x, y] = reflect(xy(fold.pointMm), axis[0]!, axis[1]!);
        const mid = { x: (x + fold.pointMm.x) / 2, y: (y + fold.pointMm.y) / 2 };
        return near({ x, y }, pair.fold.pointMm) && project(axisPath, mid).d <= PATIMPORT.snapMm;
      });
    if (matches(false) === matches(true)) return check;
    const points = first.map((p) => p.mate.pointMm);
    const mate = first[0]!.mate.pieceId;
    const exact = registeredSurfaceStitches(fit);
    const shared = (path: readonly ShirtPoint[]) =>
      path.some(
        (_, i) =>
          i + points.length <= path.length &&
          [false, true].some((rev) =>
            points.every((p, k) => near(p, path[i + (rev ? points.length - 1 - k : k)]!)),
          ),
      );
    const later = (fit.layerGuides ?? []).flatMap((g) => {
      const row = exact.get(g.id);
      if (!row) return [];
      const next = step(g.id.replace(/-\d+$/, ''));
      if (next === undefined || next <= operation) return [];
      return (g.a.pieceId === mate && shared(row.a)) || (g.b.pieceId === mate && shared(row.b))
        ? [{ next, id: g.id }]
        : [];
    });
    return {
      pieceId,
      operation,
      status: 'matched' as const,
      count: points.length,
      partner: selected === seamId ? b : a,
      later: [...new Set(later.map((l) => l.next))],
      mate,
      toward: turn.fold.toward,
      sharedGuides: later.map((l) => l.id),
    };
  } catch {
    // A user-edited path can be incomplete while the table is open.
    return check;
  }
}

// A folded edge can occupy just one part of a longer join. Follow the
// existing stations on the mate. Dividing the short run again would
// punch a second row of holes at different distances along the seam.
export function foldedPly(
  fixture: ShirtFixture,
  seam: ShirtSeam,
  key: string,
  active: readonly ShirtSeam[],
): ShirtSeam | undefined {
  const sheets = fixture.sheetLayers;
  const card = sheets?.card;
  if (
    !sheets ||
    !card ||
    seam.skipFoldMirror ||
    seam.stitchOn !== 'sewing' ||
    !seam.proportional ||
    seam.notchSections ||
    seam.zipper ||
    seam.sectionEase ||
    seam.foldPly
  )
    return;
  const turns = card.operations.filter((s) => s.foldKeys?.includes(key));
  const joins = card.operations.filter((s) => s.seamKeys?.includes(seam.id));
  if (
    turns.length !== 1 ||
    joins.length !== 1 ||
    turns[0]!.operationNumber >= joins[0]!.operationNumber
  )
    return;
  const source = sheets.folds?.find((m) => m.id === key);
  const marks = fixture.authoredPatternMarks?.filter((m) => m.id === key) ?? [];
  if (
    !source ||
    marks.length !== 1 ||
    !source.clothFold ||
    marks[0]!.skipFitting ||
    marks[0]!.pieceId !== source.pieceId ||
    marks[0]!.mode !== source.mode ||
    source.points.length !== 2 ||
    marks[0]!.points.length !== 2 ||
    source.points.some((p, i) => dist(p, marks[0]!.points[i]!) > 0) ||
    source.clothFold.side !== marks[0]!.clothFold?.side ||
    source.clothFold.toward !== marks[0]!.clothFold?.toward
  )
    return;
  const turn = savedClothFolds(fixture, marks)[0];
  if (
    !turn ||
    !turn.fold.beforeSewing ||
    !turn.fold.preFold ||
    turn.fold.angle !== 180 ||
    turn.path.length !== 2
  )
    return;
  const id = turn.pieceId;
  const [a, b] = seamChains(seam);
  const spans = [...a, ...b];
  const selection = spans.filter((s) => s.pieceId === id);
  if (selection.length !== 1 || !spans.every((s) => s.fitSewingSamples?.length)) return;
  const side = selection[0]!;
  const left = a.includes(side);
  const line = shirtStitchingContour(fixture, id);
  const ring = line && pathOf(line, true);
  if (!ring) return;
  const plan = pairShirtPatternSeam(fixture, seam, seamSpacingMm, 'sewing', false);
  if (plan.status !== 'matched') return;
  const run = plan.pairs.flatMap((p) => {
    const fold = left ? p.a : p.b,
      mate = left ? p.b : p.a;
    return fold.pieceId === id ? [{ fold, mate }] : [];
  });
  const first = run[0];
  if (!first || run.some((p) => p.mate.spanIndex !== first.mate.spanIndex)) return;
  const mate = (left ? b : a)[first.mate.spanIndex]!;
  const other = active
    .filter((s) => s.id !== seam.id)
    .flatMap((s) => seamChains(s).flat())
    .filter((s) => s.pieceId === id)
    .map((s) => pathOf(s.fitSewingSamples ?? s.samples, false));
  const samples = mirrorStations(run, turn.path, ring);
  if (!samples) return;
  // A corner can also belong to a neighbouring join. Reject a second
  // pass down an occupied edge, including a hand-drawn seam.
  for (const [i, t] of samples.entries()) {
    const next = samples[i + 1];
    if (!next) break;
    const midpoint = {
      x: (t.fold.pointMm.x + next.fold.pointMm.x) / 2,
      y: (t.fold.pointMm.y + next.fold.pointMm.y) / 2,
    };
    if (other.some((o) => o && project(o, midpoint).d <= PATIMPORT.snapMm)) return;
  }
  return companion(seam, left, side, mate, samples);
}

function companion(
  seam: ShirtSeam,
  left: boolean,
  side: ShirtSide,
  mate: ShirtSide,
  samples: Station[],
) {
  const pairs = samples.map(({ fold, mate }) =>
    left ? { a: fold, b: mate } : { a: mate, b: fold },
  );
  const weightsM = pairs.map(() => 0);
  for (let i = 1; i < pairs.length; i++) {
    const prev = pairs[i - 1]!,
      next = pairs[i]!;
    const weight = (next.a.arcMm - prev.a.arcMm + (next.b.arcMm - prev.b.arcMm)) / 4000;
    weightsM[i - 1]! += weight;
    weightsM[i]! += weight;
  }
  const last = pairs.at(-1)!;
  const geometry = (p: SewingPathStation) => [
    { pieceId: p.pieceId, spanIndex: 0, source: p.source, lengthMm: p.arcMm },
  ];
  const segment = (base: ShirtSide, k: 'a' | 'b'): ShirtSide => {
    const points = pairs.map((p) => p[k].pointMm);
    return {
      ...base,
      samples: points,
      fitSewingSamples: points,
      walkBackward: undefined,
      lengthMm: last[k].arcMm,
    };
  };
  return {
    id: seam.id + '-fold-ply',
    name: seam.name,
    operationNumber: seam.operationNumber,
    direction: 'same',
    stitchOn: 'sewing',
    proportional: true,
    sideA: segment(left ? side : mate, 'a'),
    sideB: segment(left ? mate : side, 'b'),
    foldPlyOf: { id: seam.id, side: left ? 'A' : 'B' },
    foldPly: {
      status: 'matched',
      pairs,
      geometry: { a: geometry(last.a), b: geometry(last.b) },
      chainMetrics: { lengthsM: [last.a.arcMm / 1000, last.b.arcMm / 1000], weightsM },
    },
  } satisfies ShirtSeam;
}

type Station = { fold: SewingPathStation; mate: SewingPathStation };

// A mirrored edge is parallel to an existing span. It adds stitches
// and a selectable edge, never another length to the original path.
export function foldedStitchEdges(fit: Pick<ShirtFixture, 'seams'>) {
  const edges = new Map<
    string,
    { parent: ShirtSeam; extra: ShirtSeam; side: 'A' | 'B'; part: ShirtSide }
  >();
  for (const extra of fit.seams) {
    if (!extra.foldPly || !extra.foldPlyOf) continue;
    const { id, side } = extra.foldPlyOf;
    const parent = fit.seams.find(
      (row) => row.id === id && row.operationNumber === extra.operationNumber && !row.foldPly,
    );
    if (parent)
      edges.set(id, { parent, extra, side, part: side === 'A' ? extra.sideA : extra.sideB });
  }
  return edges;
}

function mirrorStations(run: readonly Station[], axis: readonly ShirtPoint[], ring: Path) {
  if (axis.length !== 2 || !ring.closed) return;
  const a = axis[0]!,
    b = axis[1]!,
    d = dist(a, b);
  if (!(d > 0)) return;
  const nx = (b.y - a.y) / d,
    ny = (a.x - b.x) / d;
  const signed = (p: ShirtPoint) => nx * (p.x - a.x) + ny * (p.y - a.y);
  const samples: Station[] = [];
  let side = 0,
    order = 0,
    start = 0;
  let previous = 0;
  let origin: Station | undefined;
  for (const [i, { fold, mate }] of run.entries()) {
    const p = fold.pointMm,
      delta = signed(p);
    // The existing seam already has the vertex on the crease.
    if (Math.abs(delta) <= PATIMPORT.snapMm) {
      if (i && i !== run.length - 1) return;
      continue;
    }
    if (side && side !== Math.sign(delta)) return;
    side = Math.sign(delta);
    const q = { x: p.x - 2 * nx * delta, y: p.y - 2 * ny * delta };
    const near = ring.pts.filter((v) => dist(v, q) <= PATIMPORT.snapMm);
    if (near.length > 1) return;
    const hit = project(ring, near[0] ?? q);
    const pointMm = pointAt(ring, hit.s);
    if (dist(pointMm, q) > PATIMPORT.snapMm || signed(pointMm) * delta >= 0) return;
    if (!origin) {
      start = hit.s;
      origin = { fold, mate };
    }
    const arc = mod(hit.s - start + ring.total / 2, ring.total) - ring.total / 2;
    if (samples.length) {
      if (!order) order = Math.sign(arc);
      if (order * (arc - previous) <= 0) return;
    }
    previous = arc;
    const arcMm = Math.abs(arc);
    const mateMm = mate.arcMm - origin.mate.arcMm;
    if (Math.abs(arcMm - (fold.arcMm - origin.fold.arcMm)) > PATIMPORT.snapMm) return;
    samples.push({
      fold: { ...fold, spanIndex: 0, arcMm, spanArcMm: arcMm, pointMm },
      mate: { ...mate, spanIndex: 0, arcMm: mateMm, spanArcMm: mateMm },
    });
  }
  return samples.length >= 2 ? samples : undefined;
}
