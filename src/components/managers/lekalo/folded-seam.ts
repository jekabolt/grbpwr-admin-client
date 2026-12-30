import {
  mapCutSpanToSewing,
  path,
  nearest,
  clothStation,
  type Point,
  type SewingStation,
  type AuthoredSewingSide,
} from './authored-yoke';
import type { ClothFoldLine } from './cloth-fold';
import type { ShirtFixture, ShirtSeam } from './fixture';
import { shirtConstructionFeatures, shirtStitchingContour } from './sewing';

export const seamSpacingMm = 14;

type Mark = Pick<ClothFoldLine, 'path' | 'fold'>;
type Pair = { a: SewingStation; b: SewingStation };

// A candidate elsewhere on the same piece can double back or have no
// distinct start and end on the sewing line. Let normal sewing handle it.
function sewingPath(side: AuthoredSewingSide) {
  try {
    return path(mapCutSpanToSewing(side).sewingPath);
  } catch {
    return undefined;
  }
}

// Two opposite full turns shorten the sewing line by twice their
// separation. The free return is bounded by the outer two match marks.
// Locate them on the sewing line even when the marks are on the cut.
export function foldedSpan(
  short: AuthoredSewingSide,
  long: AuthoredSewingSide,
  marks: readonly Point[],
  turns: readonly Mark[],
  spacing: number,
) {
  if (!(spacing > 0) || !Number.isFinite(spacing)) throw new Error('Invalid seam spacing.');
  const a = sewingPath(short);
  const b = sewingPath(long);
  if (!a || !b) return;
  if (b.length <= a.length) return;
  const cutA = path(short.cutStations),
    cutB = path(long.cutStations);
  const project = (p: Point) => nearest(p, b);
  const candidates = marks
    .map((mark) => ({ ...project(mark), mark }))
    .filter((h) => h.arcMm > 0 && h.arcMm < b.length);
  const heads = turns.flatMap(({ fold, path: points }) => {
    if (!fold.preFold || !fold.beforeSewing || fold.angle !== 180 || points.length < 2) return [];
    const ends = [project(points[0]!), project(points.at(-1)!)];
    const guide = ends[0]!.distanceMm < ends[1]!.distanceMm ? [...points].reverse() : points;
    const hit = ends.sort((p, q) => p.distanceMm - q.distanceMm)[0]!;
    if (hit.arcMm <= 0 || hit.arcMm >= b.length) return [];
    return [{ ...hit, toward: fold.toward, guide }];
  });
  const match = (at: number) =>
    candidates.reduce<(typeof candidates)[number] | undefined>((best, c) => {
      const error = Math.abs(at - c.arcMm);
      return !best || error < Math.abs(at - best.arcMm) ? c : best;
    }, undefined);
  const returns: {
    lo: number;
    hi: number;
    marks: readonly Point[];
    outer: readonly Point[];
    inner: readonly Point[];
    outerAtEnd: boolean;
  }[] = [];
  for (let i = 0; i < heads.length; i++) {
    const outer = heads[i]!;
    const inner = heads[i + 1];
    if (!inner || inner.toward === outer.toward) continue;
    const width = Math.abs(outer.arcMm - inner.arcMm);
    if (width <= Math.max(outer.distanceMm, inner.distanceMm)) continue;
    const start = match(outer.arcMm),
      turn = match(inner.arcMm);
    if (!start || !turn || start === turn) continue;
    const end = match(2 * turn.arcMm - start.arcMm);
    if (!end || end === turn || end === start) continue;
    const lo = Math.min(start.arcMm, end.arcMm),
      hi = Math.max(start.arcMm, end.arcMm);
    if (turn.arcMm <= lo || turn.arcMm >= hi) continue;
    // Each crease must land within its own match mark's neighbourhood.
    // Prevent unrelated marks on another run from taking in fabric.
    if (
      Math.abs(start.arcMm - outer.arcMm) * 2 >= width ||
      Math.abs(turn.arcMm - inner.arcMm) * 2 >= width ||
      Math.abs(end.arcMm - (2 * turn.arcMm - start.arcMm)) * 2 >= width
    )
      continue;
    returns.push({
      lo,
      hi,
      marks:
        start.arcMm === lo ? [start.mark, turn.mark, end.mark] : [end.mark, turn.mark, start.mark],
      outer: outer.guide,
      inner: inner.guide,
      outerAtEnd: start.arcMm === hi,
    });
    i++;
  }
  if (!returns.length) return;
  returns.sort((p, q) => p.lo - q.lo);
  if (returns.some((r, i) => i > 0 && r.lo <= returns[i - 1]!.hi)) return;
  const length = b.length - returns.reduce((sum, r) => sum + (r.hi - r.lo), 0);
  // A join outside the allowed 2% stretch cannot use this correspondence.
  if (Math.max(a.length, length) > Math.min(a.length, length) * 1.02) return;
  const pairs: Pair[] = [];
  const runs: { samples: Point[]; lengthMm: number }[] = [];
  const guides: {
    outer: readonly Point[];
    inner: readonly Point[];
    from: Point;
    to: Point;
    catchPoint: Point;
    // Keep material distances in sewing order, even when the display run is reversed.
    catchMm: number;
    startMm: number;
    endMm: number;
    marks: readonly Point[];
  }[] = [];
  let begin = 0,
    from = 0,
    used = 0;
  for (const { lo, hi } of [...returns, { lo: b.length, hi: b.length }]) {
    used += lo - begin;
    const to = lo === b.length ? a.length : (used / length) * a.length;
    const steps = Math.ceil(Math.max(to - from, lo - begin) / spacing);
    for (let j = 0; j <= steps; j++) {
      const t = j / steps;
      pairs.push({
        a: clothStation(a, cutA, from + (to - from) * t),
        b: clothStation(b, cutB, begin + (lo - begin) * t),
      });
    }
    const first = pairs.at(-steps - 1)!.b;
    const last = pairs.at(-1)!;
    runs.push({
      samples: [
        first.sewing,
        ...b.segments.filter((s) => s.start > begin && s.start < lo).map((s) => s.a),
        last.b.sewing,
      ],
      lengthMm: lo - begin,
    });
    const fold = returns[guides.length];
    if (fold) {
      const other = clothStation(b, cutB, hi);
      guides.push({
        outer: fold.outer,
        inner: fold.inner,
        from: fold.outerAtEnd ? last.b.cut : other.cut,
        to: fold.outerAtEnd ? other.cut : last.b.cut,
        catchPoint: last.a.sewing,
        catchMm: last.a.arcMm,
        startMm: fold.lo,
        endMm: fold.hi,
        marks: fold.marks,
      });
    }
    begin = hi;
    from = to;
  }
  return { pairs, runs, guides, lengthsM: [a.length * 0.001, length * 0.001] as const };
}

type FoldedSpan = NonNullable<ReturnType<typeof foldedSpan>>;

function joint(
  pairs: Pair[],
  lengthsM: readonly [number, number],
  swap: boolean,
  backing?: Pick<FoldedSpan, 'runs' | 'guides'> & { side: 0 | 1 },
) {
  const weightsM = pairs.map(() => 0);
  for (let i = 1; i < pairs.length; i++) {
    const prev = pairs[i - 1]!,
      cur = pairs[i]!;
    const da = cur.a.arcMm - prev.a.arcMm;
    if (da === 0) continue;
    const db = cur.b.arcMm - prev.b.arcMm;
    const weight = (da + db) * 0.00025;
    weightsM[i - 1]! += weight;
    weightsM[i]! += weight;
  }
  const needle = (s: SewingStation) => ({ point: s.sewing, node: -1 });
  return {
    backing,
    pairs: pairs.map(({ a, b }) => ({ a: needle(swap ? b : a), b: needle(swap ? a : b) })),
    chainMetrics: { lengthsM: swap ? ([lengthsM[1], lengthsM[0]] as const) : lengthsM, weightsM },
  };
}

function oriented(s: ShirtSeam, swap: boolean) {
  const a = s.sideA.samples,
    b = s.direction === 'reversed' ? [...s.sideB.samples].reverse() : s.sideB.samples;
  return swap ? ([b, a] as const) : ([a, b] as const);
}

export function foldedJoints(
  fixture: ShirtFixture,
  folds: readonly ClothFoldLine[],
  spacing: number,
) {
  const result = new Map<string, ReturnType<typeof joint>>();
  if (folds.length < 2) return result;
  const singles = fixture.seams.filter(
    (s) => !s.sideATail?.length && !s.sideBTail?.length && s.stitchOn !== 'cut' && !s.zipper,
  );
  const contour = (id: string) =>
    shirtStitchingContour(fixture, id) ??
    fixture.pieces.find((p) => p.pieceId === id)?.contours[0].vertices.map((v) => v.pointMm);
  for (const seam of singles)
    for (const swap of [false, true]) {
      const base = swap ? seam.sideB : seam.sideA;
      const folded = swap ? seam.sideA : seam.sideB;
      const turns = folds.filter((f) => f.pieceId === folded.pieceId && f.fold.preFold);
      if (turns.length < 2) continue;
      const marks = shirtConstructionFeatures(fixture, folded.pieceId)?.notches.map((n) => n.at);
      const one = contour(base.pieceId),
        two = contour(folded.pieceId);
      if (!marks?.length || !one || !two) continue;
      const [a, b] = oriented(seam, swap);
      const plan = foldedSpan(
        { cutStations: a, sewingContour: one },
        { cutStations: b, sewingContour: two },
        marks,
        turns,
        spacing,
      );
      if (!plan) continue;
      const runs =
        !swap && seam.direction === 'reversed'
          ? plan.runs.reverse().map((r) => ({ ...r, samples: r.samples.reverse() }))
          : plan.runs;
      result.set(
        seam.id,
        joint(plan.pairs, plan.lengthsM, swap, {
          side: swap ? 0 : 1,
          runs,
          guides: plan.guides,
        }),
      );
      // Another ply sewn to exactly the same run shares its stations once.
      for (const other of singles) {
        if (other === seam || result.has(other.id)) continue;
        const flip = other.sideB.pieceId === base.pieceId;
        const run = flip ? other.sideB : other.sideA;
        if (run.pieceId !== base.pieceId) continue;
        const [first, second] = oriented(other, flip);
        const same = (p: Point, q: Point) => p.x === q.x && p.y === q.y;
        const forward = same(a[0]!, first[0]!) && same(a.at(-1)!, first.at(-1)!);
        if (!forward && !(same(a[0]!, first.at(-1)!) && same(a.at(-1)!, first[0]!))) continue;
        const edge = contour((flip ? other.sideA : other.sideB).pieceId);
        if (!edge) continue;
        const cutStations = forward ? second : [...second].reverse();
        const target = sewingPath({ cutStations, sewingContour: edge });
        if (!target) continue;
        const cut = path(cutStations);
        const stations = plan.pairs
          .map((p) => p.a)
          .filter((p, i, list) => !i || p.arcMm !== list[i - 1]!.arcMm);
        const span = stations.at(-1)!.arcMm;
        result.set(
          other.id,
          joint(
            stations.map((a) => ({
              a,
              b: clothStation(target, cut, target.length * (a.arcMm / span)),
            })),
            [span * 0.001, target.length * 0.001],
            flip,
          ),
        );
      }
    }
  return result;
}
