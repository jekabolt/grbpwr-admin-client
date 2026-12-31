import { compound, verifySpans, type SpanSelection } from './desk-chain';
import { seamChains } from './seam-chain';
import { protectCorrection, type Protection } from './desk-protect';
import { v4 as uuidv4 } from 'uuid';
import { dartPaths } from './darts';
import { edgeLengthSpan } from './edge-length';
import { inspectCornerFold, cornerFoldToleranceMm } from './corner-fold-check';
import { allowanceLayout, initialAllowanceProfile } from './seam-allowance';
import { shownPrecisionCut } from './precision-pattern-preview';
import { shirtConstructionFeatures } from './sewing';
import { dist, lerp, distanceToPolyline } from 'lib/grade-map/geom';
import type { ShirtFixture as Fixture, ShirtPoint as Point } from './fixture';
import { stitchStations } from './contour-stitch';
import { contourMove, moveStations, type Station } from './contour-geometry';
import { editableSeamSpan } from './contour-seam-span';
import { planChestWidth, readShirtChest } from './chest-adjustment';
import { mm, signed, reviewContour, type ContourPlan } from './contour-review';
import { stageDesk, type DeskState, type FitStep } from './contour-session';
import { fitPair, type Change } from './contour-fit';
import { checkChangedPieces } from './studio-check';
import {
  compareSections,
  needsLinkedFix,
  seamWithinTolerance,
  type Tolerance,
} from './contour-seams';
import {
  inspectTrueCurve,
  planTrueCurve,
  type TrueCurveSide,
  type TrueSeamEnd,
  type TrueTangentMode,
} from './curve-truing';
import { linePath } from './hand-geometry';
import { sampleWidthStations } from './local-back-width';

import { tasks, type Task } from './desk-landmarks';
export { tasks, type Task };
export type Reference = { from: string; to: string };
export type Span = { pieceId: string; a: Point; b: Point };
export type Basis = {
  value: number;
  spans: Span[];
  axis: 'x' | 'y' | 'angle' | 'distance';
  refs?: Reference;
  intake?: number;
};
export type Trial = {
  next: DeskState;
  title: string;
  description: string;
  before: number;
  after: number;
  spans: Span[];
  unit?: '°';
  seam?: string;
  correction?: {
    changes: number[];
    risk: number;
    newGaps: number;
    adjacent: string[];
    existingGaps: number;
    ease: number;
    residual: number;
    worstSection?: number;
    allowanceWarnings: string[];
    unverifiedEnds: number;
    angleIncrease: number;
    movement: number;
    measures: number;
    notch: boolean;
  };
};
export function material(f: Fixture, id: string) {
  const p = f.pieces.find((v) => v.pieceId === id);
  if (!p) throw Error('Choose a piece on the table.');
  const sew = stitchStations(f, p);
  return { ring: sew ?? p.contours[0].vertices, sewing: !!sew };
}
function vertex(ring: readonly Station[], key: string) {
  const v = ring.find((s) => s.vertexId === key);
  if (!v) throw Error('Choose the reference points again.');
  return v.pointMm;
}
export function landmarks(f: Fixture, id: string, task: Task) {
  const sample = f.canonicalShirt || f.gradedShirt;
  const { ring } = material(f, id);
  const imported: Partial<Record<Task, RegExp>> = {
    armhole: /arm[ _-]?hole|пройм/iu,
    neck: /neck(line)?|горловин/iu,
    shoulder: /shoulder|плеч/iu,
    shoulderLength: /shoulder|плеч/iu,
    sleeve: /sleeve[ _-]?underarm|under[ _-]?sleeve|шов рукав/iu,
    sleeveLength: /sleeve[ _-]?underarm|under[ _-]?sleeve|шов рукав/iu,
    hem: /\bside\b|боков/iu,
    side: /\bside\b|боков/iu,
    cap: /arm[ _-]?hole|sleeve[ _-]?cap|окат|пройм/iu,
  };
  const matches =
    !sample || task === 'side' || task === 'cap'
      ? imported[task]
      : task === 'armhole'
        ? /armhole/i
        : task === 'neck'
          ? /^Neckline/i
          : task === 'shoulder' || task === 'shoulderLength'
            ? /^(Right|Left) shoulder/i
            : task === 'sleeve' || task === 'sleeveLength'
              ? /sleeve underarm/i
              : task === 'hem'
                ? /^(Right|Left) side/i
                : null;
  if (!matches) return [];
  const label = (f.pieceDisplayNames?.get(id) ?? '') + ' ' + id;
  const sleeve = /sleeve|рукав|^SL_| SL_/iu.test(label);
  const excludedByName =
    (!sample &&
      ((task === 'armhole' && sleeve) || (task === 'neck' && /collar|воротник/iu.test(label)))) ||
    (task === 'cap' && !sleeve);
  const spans = f.seams
    .filter((s) => {
      const role = s.constructionRole;
      if (!role) return !excludedByName && matches.test(s.name);
      if (task === 'armhole' || task === 'neck') return role.startsWith(task + '-');
      if (task === 'shoulder' || task === 'shoulderLength') return role === 'shoulder';
      if (task === 'sleeve' || task === 'sleeveLength') return role === 'underarm';
      if (task === 'cap') return role.startsWith('armhole-');
      return (task === 'hem' || task === 'side') && role === 'side';
    })
    .flatMap((seam) =>
      [seam.sideA, seam.sideB].flatMap((side, i) => {
        if (
          side.pieceId !== id ||
          (seam.constructionRole
            ? seam.constructionRole.endsWith((i === 0) !== (task === 'cap') ? '-b' : '-a')
            : (task === 'armhole' && /^SL_/.test(id)) || (task === 'neck' && /^CLR/.test(id)))
        )
          return [];
        const span = editableSeamSpan(f, seam, side, !i);
        if (!span || ![span.start, span.end].every((key) => ring.some((v) => v.vertexId === key)))
          return [];
        const high = vertex(ring, span.start).y >= vertex(ring, span.end).y;
        return [{ from: high ? span.start : span.end, to: high ? span.end : span.start }];
      }),
    );
  if (task === 'cap' && spans.length) {
    const top = ring.reduce((a, b) => (a.pointMm.y > b.pointMm.y ? a : b));
    const bottom = spans.map((s) => s.to).sort((a, b) => vertex(ring, a).y - vertex(ring, b).y)[0]!;
    return top.vertexId === bottom ? [] : [{ from: top.vertexId, to: bottom }];
  }
  if (task === 'sleeveLength' && spans.length === 2) {
    const top = ring.reduce((a, b) => (a.pointMm.y > b.pointMm.y ? a : b));
    const bottom = spans.map((s) => s.to).sort((a, b) => vertex(ring, a).y - vertex(ring, b).y)[0]!;
    return [{ from: top.vertexId, to: bottom }];
  }
  if (task === 'sleeve')
    return spans.length === 2 ? [{ from: spans[0]!.from, to: spans[1]!.from }] : [];
  // Back neckline has two high corners. Locate its lowest station on the actual span.
  if (task === 'neck' && (id === 'BP' || !sample) && spans.length) {
    const a = spans[0]!;
    const arc = [edgeLengthSpan(ring, a.from, a.to)!, edgeLengthSpan(ring, a.to, a.from)!].sort(
      (a, b) => linePath(a.map((v) => v.pointMm)).total - linePath(b.map((v) => v.pointMm)).total,
    )[0]!;
    const bottom = arc.reduce((a, b) => (a.pointMm.y < b.pointMm.y ? a : b));
    return [{ from: a.from, to: bottom.vertexId }];
  }
  if (task === 'hem' && spans.length) {
    const top = ring.reduce((a, b) => (a.pointMm.y > b.pointMm.y ? a : b));
    return [{ from: top.vertexId, to: spans[0]!.to }];
  }
  return spans.filter(
    (s, i) => s.from !== s.to && spans.findIndex((v) => v.from === s.from && v.to === s.to) === i,
  );
}
const angle = (a: Point, b: Point) => (Math.atan2(a.y - b.y, Math.abs(b.x - a.x)) * 180) / Math.PI;
function cross(ring: readonly Station[], y: number) {
  const hits = ring
    .flatMap((v, i) => {
      const a = v.pointMm,
        b = ring[(i + 1) % ring.length]!.pointMm;
      if (a.y > y === b.y > y) return [];
      const ratio = (y - a.y) / (b.y - a.y);
      return [{ p: lerp(a, b, ratio), ratio, i }];
    })
    .sort((a, b) => a.p.x - b.p.x);
  if (hits.length !== 2 || hits[1]!.p.x - hits[0]!.p.x < 5)
    throw Error('Tap a level crossing two sides of the panel.');
  return hits;
}
// Subtract the intake intercepted at this specific level. The nominal mouth
// width is not the sewn reduction at every height of a shaped dart.
export function waistIntake(f: Fixture, id: string, l: Point, r: Point) {
  const intervals = (f.authoredDarts ?? [])
    .filter((d) => d.dart.pieceId === id)
    .flatMap((d) => {
      const points = dartPaths(d);
      const hits = points
        .flatMap((a, i) => {
          const b = points[(i + 1) % points.length]!;
          if (a.y > l.y === b.y > l.y) return [];
          return [lerp(a, b, (l.y - a.y) / (b.y - a.y)).x];
        })
        .sort((a, b) => a - b);
      if (!hits.length) return [];
      if (hits.length !== 2 || hits[0]! < l.x - 0.01 || hits[1]! > r.x + 0.01)
        throw Error('Choose a level with two clear dart legs.');
      return [{ a: hits[0]!, b: hits[1]! }];
    })
    .sort((a, b) => a.a - b.a);
  if (intervals.some((v, i) => i > 0 && v.a < intervals[i - 1]!.b))
    throw Error('Dart intakes overlap at this level.');
  return intervals.reduce((n, v) => n + v.b - v.a, 0);
}
export function waistLevel(f: Fixture, id: string) {
  const { ring } = material(f, id);
  const ys = ring.map((v) => v.pointMm.y);
  return Math.min(...ys) + (Math.max(...ys) - Math.min(...ys)) * 0.4;
}
export function basis(f: Fixture, id: string, task: Task, refs?: Reference, level?: number): Basis {
  if (task === 'chest') {
    const { frames } = readShirtChest(f);
    return {
      value: frames.reduce((n, r) => n + r.width, 0),
      axis: 'x',
      spans: frames.map(({ pieceId, ends }) => ({ pieceId, a: ends[0], b: ends[1] })),
    };
  }
  const { ring } = material(f, id);
  if (task === 'waist') {
    const [l, r] = cross(ring, level ?? waistLevel(f, id));
    const intake = waistIntake(f, id, l!.p, r!.p);
    return {
      intake,
      value: r!.p.x - l!.p.x - intake,
      axis: 'x',
      spans: [{ pieceId: id, a: l!.p, b: r!.p }],
    };
  }
  if (!refs || refs.from === refs.to) throw Error('Tap a fixed reference, then the point to move.');
  const a = vertex(ring, refs.from),
    b = vertex(ring, refs.to);
  if (task === 'shoulderLength') {
    const value = dist(a, b);
    if (value < 2) throw Error('Choose the neck point and shoulder tip.');
    return { value, axis: 'distance', refs, spans: [{ pieceId: id, a, b }] };
  }
  const axis = task === 'width' || task === 'sleeve' ? 'x' : task === 'shoulder' ? 'angle' : 'y';
  const value = axis === 'angle' ? angle(a, b) : Math.abs(b[axis] - a[axis]);
  if (axis === 'angle' && Math.abs(a.x - b.x) < 2)
    throw Error('Choose the neck point and shoulder tip.');
  return { value, axis, refs, spans: [{ pieceId: id, a, b }] };
}
export function trial(state: DeskState, steps: FitStep[], title: string) {
  if (!steps.length) throw Error('No geometry to change.');
  return stageDesk(state, [{ pieceId: steps[0]!.pieceId, fitting: title, steps }]);
}
export type Distribution = 'both' | 'first' | 'second';
function part(dist: Distribution, i: number) {
  return dist === 'both' ? 0.5 : Number(i === (dist === 'first' ? 0 : 1));
}
function warp(id: string, ring: readonly Station[], fn: (pt: Point) => Point): FitStep {
  const offsets = ring.flatMap(({ pointMm: p, vertexId }) => {
    const q = fn(p);
    return dist(p, q) > 1e-8 ? [{ vertexId, dx: q.x - p.x, dy: q.y - p.y }] : [];
  });
  if (!offsets.length) throw Error('Choose a longer section.');
  return { pieceId: id, proposal: { move: contourMove(offsets) } };
}
function waistSteps(
  f: Fixture,
  id: string,
  level: number,
  amount: number,
  share: Distribution,
  reach: number,
): FitStep[] {
  const { ring, sewing } = material(f, id);
  const hits = cross(ring, level);
  const steps: FitStep[] = [];
  hits.forEach(({ i, p }, index) => {
    const dx = amount * part(share, index) * (index === 0 ? -1 : 1);
    if (!dx) return;
    const a = ring[i]!,
      b = ring[(i + 1) % ring.length]!;
    const left = dist(p, a.pointMm),
      right = dist(p, b.pointMm);
    if (Math.min(left, right) < 0.02) {
      const move = moveStations(
        ring,
        [left < right ? a.vertexId : b.vertexId],
        { x: dx, y: 0 },
        { before: reach, after: reach },
      );
      steps.push({ pieceId: id, proposal: { move } });
      return;
    }
    const start = a.vertexId,
      end = b.vertexId,
      length = left + right;
    const r = Math.min(reach, left, right);
    if (r < 1) throw Error('Tap a level farther from a corner.');
    const points = Array.from({ length: 25 }, (_, j) => {
      const t = (j - 12) / 12;
      const at = lerp(a.pointMm, b.pointMm, (left + r * t) / length);
      return { x: at.x + dx * (1 - t * t) ** 2, y: at.y };
    });
    steps.push({
      pieceId: id,
      operation: {
        kind: 'reshape',
        sewing,
        start,
        end,
        seed: uuidv4(),
        lo: left - r,
        hi: left + r,
        points,
      },
    });
  });
  return steps;
}
export function construct(
  state: DeskState,
  id: string,
  task: Task,
  amount: number,
  refs?: Reference,
  level?: number,
  share: Distribution = 'both',
  reach = 65,
): Trial {
  const f = state.plan.candidate,
    start = basis(f, id, task, refs, level);
  const deg = start.axis === 'angle';
  const target = start.value + amount;
  if (
    !Number.isFinite(amount) ||
    Math.abs(amount) < 0.01 ||
    Math.abs(amount) > (deg ? 40 : 200) ||
    !Number.isFinite(reach) ||
    reach < 2 ||
    reach > 300
  )
    throw Error('Check the change and blend distance.');
  if (deg ? Math.abs(target) >= 85 : target <= 0) throw Error('Choose a smaller change.');
  const title = tasks[task] + ' ' + (deg ? Number(amount.toFixed(2)) + '°' : signed(amount));
  const { ring } = material(f, id);
  const make = (delta: number) => {
    if (task === 'chest') {
      const { frames } = readShirtChest(f);
      return frames.flatMap((frame, i) => {
        const shift = (delta * part(share, i === 2 ? 1 : 0)) / (i === 2 ? 1 : 2);
        if (!shift) return [];
        const plan = planChestWidth(frame, shift);
        const { ring, sewing } = material(f, frame.pieceId);
        return [
          sampled(
            frame.pieceId,
            sewing,
            sampleWidthStations(ring, plan.along, plan.levels, plan.map),
          ),
        ];
      });
    }
    if (task === 'waist') return waistSteps(f, id, level ?? waistLevel(f, id), delta, share, reach);
    const { a, b } = start.spans[0]!;
    if (task === 'hem' || task === 'sleeveLength') {
      const sign = Math.sign(b.y - a.y) || -1;

      return [
        warp(id, ring, (p) => {
          const t = Math.max(
            0,
            Math.min(1, 1 + ((p.y - b.y) * sign + Math.min(30, start.value * 0.1)) / reach),
          );
          return { x: p.x, y: p.y + sign * delta * t * t * (3 - 2 * t) };
        }),
      ];
    }
    if (task === 'sleeve') {
      const length = Math.abs(b.x - a.x);
      const left = Math.min(a.x, b.x);
      if (length < 2) throw Error('Choose both underarm points.');
      const cuff = Math.min(...ring.map((s) => s.pointMm.y));
      const height = Math.min(a.y, b.y) - cuff;
      if (height < 2) throw Error('Choose the underarm points above the cuff.');
      return [
        warp(id, ring, (p) => {
          const t = Math.min(1, (p.y - cuff) / height);
          return {
            x:
              p.x +
              delta *
                ((p.x - left) / length - part(share, a.x < b.x ? 0 : 1)) *
                t *
                t *
                (3 - 2 * t),
            y: p.y,
          };
        }),
      ];
    }
    if (!refs) throw Error('Choose both points.');
    const rad = ((start.value + delta) * Math.PI) / 180;
    const d = dist(a, b);
    const v = deg
      ? {
          x: a.x + Math.sign(b.x - a.x) * d * Math.cos(rad) - b.x,
          y: a.y - d * Math.sin(rad) - b.y,
        }
      : start.axis === 'distance'
        ? { x: ((b.x - a.x) * delta) / d, y: ((b.y - a.y) * delta) / d }
        : start.axis === 'x'
          ? { x: (Math.sign(b.x - a.x) || 1) * delta, y: 0 }
          : { x: 0, y: (Math.sign(b.y - a.y) || -1) * delta };
    const distance = Math.min(reach, d * 0.98);
    const move = moveStations(ring, [refs.to], v, { before: distance, after: distance });
    return [{ pieceId: id, proposal: { move } }];
  };
  const y = task === 'waist' ? start.spans[0]!.a.y : level;
  let delta = amount;
  for (let i = 0; i < 4; i++) {
    const next = trial(state, make(delta), title);
    if (
      task === 'waist' &&
      (f.authoredDarts ?? []).some(
        (v) =>
          v.dart.pieceId === id &&
          !next.plan.candidate.authoredDarts?.some((w) => w.dart.id === v.dart.id),
      )
    )
      throw Error('A dart would be lost. Reduce the change.');
    const end = basis(next.plan.candidate, id, task, refs, y);
    if (Math.abs(end.value - target) <= 0.05) {
      if (refs && task !== 'sleeve' && dist(start.spans[0]!.a, end.spans[0]!.a) > 0.02)
        throw Error('Reference moved. Reduce the blend distance.');
      if (
        deg &&
        Math.abs(
          dist(end.spans[0]!.a, end.spans[0]!.b) - dist(start.spans[0]!.a, start.spans[0]!.b),
        ) > 0.02
      )
        throw Error('Shoulder span changed.');
      return {
        next,
        title,
        description: tasks[task],
        before: start.value,
        after: end.value,
        spans: end.spans,
        unit: deg ? '°' : undefined,
      };
    }
    if ((task !== 'chest' && task !== 'waist') || Math.abs(end.value - start.value) < 0.005) break;
    delta *= amount / (end.value - start.value);
  }
  throw Error('Could not verify the target. Try a smaller change or different references.');
}

// Rotate the ring at an unchanged segment, then keep only the affected arc.
// The drawing and the source material use the same IDs even after replay.
function sampled(
  pieceId: string,
  sewing: boolean,
  input: { source: Point; point: Point; vertexId?: string }[],
): FitStep {
  const moved = (v: (typeof input)[number]) => dist(v.source, v.point) > 1e-7;
  const samples = input.filter(
    (v, i) =>
      v.vertexId ||
      moved(v) ||
      moved(input[(i + 1) % input.length]!) ||
      moved(input[(i + input.length - 1) % input.length]!),
  );
  const stable = (v: (typeof input)[number]) => !!v.vertexId && !moved(v);
  const cut = samples.findIndex(
    (v, i) => stable(v) && stable(samples[(i + samples.length - 1) % samples.length]!),
  );
  if (cut < 0 || !samples.some(moved)) throw Error('No stable reference outside this blend.');
  const arc = [...samples.slice(cut), ...samples.slice(0, cut)];
  let a = 0,
    b = arc.length - 1;
  while (a < b && stable(arc[a + 1]!)) a++;
  while (b > a && stable(arc[b - 1]!)) b--;
  const range = arc.slice(a, b + 1);
  const src = linePath(range.map((v) => v.source));
  if (src.pts.length !== range.length) throw Error('Two blend references coincide.');
  return {
    pieceId,
    operation: {
      kind: 'reshape',
      sewing,
      start: range[0]!.vertexId!,
      end: range.at(-1)!.vertexId!,
      points: range.map((v) => v.point),
      sourceMm: [...src.cum],
      lo: 0,
      hi: src.total,
      seed: uuidv4(),
    },
  };
}
function blendStep(f: Fixture, side: TrueCurveSide) {
  const { ring, sewing } = material(f, side.pieceId);
  if ((side.role === 'sewing-boundary') !== sewing)
    throw Error('Check the stitch boundary before blending.');
  return sampled(
    side.pieceId,
    sewing,
    side.stations!.map((v) => {
      const ref = v.sourceIndex === undefined ? undefined : ring[v.sourceIndex];
      if (v.sourceIndex !== undefined && (!ref || dist(ref.pointMm, v.sourcePoint) > 0.001))
        throw Error('The stitching points changed order.');
      return { source: v.sourcePoint, point: v.point, vertexId: ref?.vertexId };
    }),
  );
}
export function trueEnd(
  state: DeskState,
  seamId: string,
  end: TrueSeamEnd,
  mode: TrueTangentMode,
  reach: number,
): Trial {
  const f = state.plan.candidate,
    seam = f.seams.find((v) => v.id === seamId);
  if (!seam) throw Error('Choose a seam first.');
  const curve = planTrueCurve(f, seam, end, mode, reach);
  if (curve.gapDegrees < 0.25) throw Error('Already smooth at this end.');
  const title = 'True ' + seam.name + ' · ' + end;
  const next = trial(
    state,
    curve.sides.flatMap((s) => (s.stations ? [blendStep(f, s)] : [])),
    title,
  );
  const after = next.plan.candidate,
    changed = after.seams.find((s) => s.id === seam.id);
  if (!changed) throw Error('The join was lost.');
  const result = inspectTrueCurve(after, changed, end, reach);
  if (result.lengths.some((v, i) => Math.abs(curve.lengths[i]! - v) > 0.1))
    throw Error('This blend changes the stitch length. Try a shorter reach.');
  if (result.gapDegrees >= curve.gapDegrees || result.gapDegrees > 1)
    throw Error('No smooth join here. Try a different reach or fixed side.');
  return {
    title,
    description: 'Join angle',
    unit: '°',
    next,
    before: curve.gapDegrees,
    after: result.gapDegrees,
    spans: [],
    seam: seamId,
  };
}
export function seeSeam(
  state: DeskState,
  active: string,
  seam: string,
  skipped: ReadonlySet<string>,
  tolerance: Tolerance,
) {
  const report = reviewContour(
    state.source,
    state.plan.candidate,
    active,
    skipped,
    tolerance,
    undefined,
    undefined,
    new Set([seam]),
  );
  return { review: report, change: report.seams.find((s) => s.id === seam) };
}
export type Choice = 'first' | 'second' | 'both';
function errorMetric(change: Pick<Change, 'row'>) {
  if (!change.row) return Infinity;
  return Math.max(
    Math.abs(change.row.differenceMm),
    ...(change.row.notches?.sections ?? change.row.referenceSections ?? []).map((v) =>
      Math.abs(v.differenceMm),
    ),
  );
}
export function balance(
  state: DeskState,
  active: string,
  seam: string,
  choice: Choice,
  skipped: ReadonlySet<string>,
  tolerance: Tolerance,
  protect: Protection = 'free',
  selection?: SpanSelection,
): Trial {
  const { review, change } = seeSeam(state, active, seam, skipped, tolerance);
  const row = change?.row;
  if (!row || !change || row.passes) throw Error('Choose a measurable join.');
  const selected = compound(row.seam) ? selection : undefined;
  if (!selected && (compound(row.seam) || row.seam.sideA.pieceId === row.seam.sideB.pieceId))
    throw Error('Choose a section on each side in Balance.');
  const ids = seamChains(row.seam).map((parts, side) => parts[selected?.[side] ?? 0]?.pieceId);
  if (!ids[0] || !ids[1] || (choice === 'both' && ids[0] === ids[1]))
    throw Error('Choose two different pieces.');
  const address = (side: 0 | 1) => (selected ? { side, index: selected[side] } : undefined);
  const steps: FitStep[] = [];
  const ctx = { original: state.source, active, skipped };
  const notch = change.check.kind === 'notch';
  if (choice === 'both' && notch) throw Error('Choose which notch to move.');
  const i = choice === 'second' ? 1 : 0;
  const split = choice === 'both';
  const anchor = protect === 'start' || protect === 'end' ? protect : 'center';
  const first = fitPair(
    ctx,
    { review, plan: state.plan },
    change,
    ids[i]!,
    anchor,
    split ? row.differenceMm / (2 * row.ratio) : undefined,
    address(i),
  );
  steps.push(first.step);
  if (split) {
    const remaining = first.review.seams.find((s) => s.id === seam);
    if (
      !remaining?.row ||
      remaining.check.kind === 'notch' ||
      Math.abs(remaining.row.differenceMm) < 0.02
    )
      throw Error('Use a single edge to correct this join.');
    steps.push(fitPair(ctx, first, remaining, ids[1]!, anchor, undefined, address(1)).step);
  }
  const title = (notch ? 'Return notch · ' : 'Balance · ') + change.name;
  const next = trial(state, steps, title);
  protectCorrection(state.plan, next.plan, protect);
  const after = seeSeam(next, active, seam, skipped, tolerance).change;
  if (!after?.row || after.row.notches?.message || after.check.kind === 'pair')
    throw Error('Notch pairs could not be verified.');
  if (
    compareSections(row, after.row, tolerance).level.priority >= 4 ||
    (notch && errorMetric(after) >= errorMetric(change) - 0.005) ||
    errorMetric(after) > errorMetric(change) + 0.05 ||
    (!notch && Math.abs(after.row.differenceMm) > 0.05)
  )
    throw Error('The correction would worsen a notch interval. Adjust it by hand.');
  if (selected) verifySpans(row, after.row, selected, choice);
  const changes = notch ? [first.delta] : [after.row.a - row.a, after.row.b - row.b];
  const impact = reviewContour(
    state.plan.candidate,
    next.plan.candidate,
    active,
    skipped,
    tolerance,
  );
  const neighbors = impact.seams.filter((s) => s.id !== seam);
  const adjacent = neighbors.filter((s) => needsLinkedFix(s, tolerance)).map((s) => s.name);
  const allowanceWarnings = checkChangedPieces(
    state.plan.candidate,
    next.plan.candidate,
    impact.changedIds,
  );
  const sections = after.row.notches?.sections ?? after.row.referenceSections;
  const worstSection = sections?.length
    ? Math.max(...sections.map((s) => Math.abs(s.differenceMm)))
    : undefined;
  let unverifiedEnds = 0;
  const risk = impact.notices.filter(
    (s) => s.status === 'Not measured' || s.status === 'Removed',
  ).length;
  let angleIncrease = 0;
  if (!notch)
    for (const end of ['start', 'end'] as const) {
      let before;
      try {
        before = inspectTrueCurve(state.plan.candidate, row.seam, end, 25);
      } catch {
        unverifiedEnds++;
        continue;
      }
      const updated = inspectTrueCurve(next.plan.candidate, after.row.seam, end, 25);
      angleIncrease = Math.max(angleIncrease, updated.gapDegrees - before.gapDegrees);
    }
  const measures = measureChanges(state.plan, next.plan).reduce((n, m) => n + Math.abs(m.delta), 0);
  return {
    correction: {
      changes,
      notch,
      newGaps: adjacent.length,
      existingGaps: neighbors.filter(
        (s) => !seamWithinTolerance(s, tolerance) && !needsLinkedFix(s, tolerance),
      ).length,
      adjacent,
      ease: after.row.expectedB - after.row.a,
      residual: Math.abs(after.row.differenceMm),
      worstSection,
      allowanceWarnings,
      unverifiedEnds,
      angleIncrease,
      risk: risk + allowanceWarnings.length,
      measures,
      movement: Math.max(...changes.map(Math.abs)),
    },
    title,
    next,
    description: notch ? 'Worst interval' : 'Off plan',
    before: notch ? errorMetric(change) : Math.abs(row.differenceMm),
    after: notch ? errorMetric(after) : Math.abs(after.row.differenceMm),
    spans: [],
    seam,
  };
}
// Measurements are reported relative to the project. Restoring a value may remove it
// entirely from the second report, which must still count as a delta for this step.
function measureChanges(before: ContourPlan, after: ContourPlan) {
  const values = (plan: ContourPlan) =>
    new Map(
      (plan.effects ?? []).flatMap((e) =>
        e.measurement ? [[e.measurement.id, e.measurement] as const] : [],
      ),
    );
  const a = values(before),
    b = values(after);
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((id) => {
    const current = b.get(id),
      previous = a.get(id);
    const m = current ?? previous!;
    const delta = (current?.after ?? m.before) - (previous?.after ?? m.before);
    return Math.abs(delta) > 0.01 ? [{ name: m.name, delta }] : [];
  });
}
export function rankCorrections(options: Partial<Record<Choice, Trial | string>>) {
  return (['first', 'second', 'both'] as const)
    .flatMap((choice) => {
      const result = options[choice];
      if (typeof result !== 'object' || !result.correction) return [];
      return [{ choice, ...result.correction }];
    })
    .sort(
      (a, b) =>
        a.risk - b.risk ||
        a.newGaps - b.newGaps ||
        a.unverifiedEnds - b.unverifiedEnds ||
        Math.round((a.worstSection ?? 0) * 10) - Math.round((b.worstSection ?? 0) * 10) ||
        Math.round(a.angleIncrease * 4) - Math.round(b.angleIncrease * 4) ||
        a.measures - b.measures ||
        a.movement - b.movement,
    );
}
export function consequences(
  before: ContourPlan,
  after: ContourPlan,
  active: string,
  skipped: ReadonlySet<string>,
  tolerance: Tolerance,
) {
  const impact = reviewContour(before.candidate, after.candidate, active, skipped, tolerance);
  return {
    seams: impact.seams.map((s) => ({
      change: s,
      id: s.id,
      label:
        s.name +
        ' · ' +
        (s.row
          ? (!seamWithinTolerance(s, tolerance) && !needsLinkedFix(s, tolerance)
              ? 'existing gap '
              : 'gap ') + mm(errorMetric(s))
          : 'not measured'),
      warning: !seamWithinTolerance(s, tolerance),
      worsened: needsLinkedFix(s, tolerance),
    })),
    checks: impact.notices
      .filter((s) => s.status !== 'Shape changed')
      .map((s) => s.name + ' · ' + s.status),
    measures: measureChanges(before, after).map(
      (m) => 'Measure · ' + m.name + ' ' + signed(m.delta),
    ),
  };
}

// Fold back the allowance on its own panel. Never infer a saved pressing
// direction or let a reconstructed imported cut silently change other edges.
export function matchFold(state: DeskState, seamId: string, end: TrueSeamEnd, id: string): Trial {
  const f = state.plan.candidate;
  const seam = f.seams.find((v) => v.id === seamId);
  if (!seam) throw Error('Choose a seam first.');
  const atA = seam.sideA.pieceId === id;
  if (seam.allowancePress === (atA ? 'toward-b' : 'toward-a'))
    throw Error('Switch to the panel receiving the pressed allowance.');
  const side = inspectTrueCurve(f, seam, end, 25).sides.find((s) => s.pieceId === id);
  if (!side) throw Error('Choose a panel along this seam.');
  const { ring, sewing } = material(f, id);
  const piece = f.pieces.find((v) => v.pieceId === id)!;
  const layout = allowanceLayout(ring, shirtConstructionFeatures(f, id)?.fold ?? undefined);
  const corner = layout.corners.find((c) => c.editable && dist(c.point, side.anchor) < 0.1);
  if (!corner) throw Error('Choose a convex corner off the fold.');
  const cut = shownPrecisionCut(f, piece);
  const base =
    f.allowanceProfiles?.get(id) ??
    initialAllowanceProfile(layout, f.authoredAllowances?.get(id), sewing ? cut : undefined);
  const alignment = (index: number) => {
    const p = layout.points[(index + ring.length) % ring.length]!;
    return (
      ((p.x - corner.point.x) * side.tangent.x + (p.y - corner.point.y) * side.tangent.y) /
      dist(p, corner.point)
    );
  };
  const a = alignment(corner.index - 1),
    b = alignment(corner.index + 1);
  if (Math.abs(a - b) < 0.01 || Math.max(a, b) < 0.98)
    throw Error('Ambiguous direction at the corner.');
  const first = a > b ? 'after' : 'before';
  const inspect = (profile: typeof base, outline: readonly Point[]) => {
    const report = inspectCornerFold(layout, corner, profile, outline, first);
    if (report.limited || report.tangentApproximation)
      throw Error('Cannot verify the full fold here.');
    return { gap: Math.max(report.gap?.mm ?? 0, report.overhang?.mm ?? 0), reach: report.reach };
  };
  const before = inspect(base, cut);
  if (before.gap <= cornerFoldToleranceMm) throw Error('The folded edges already meet.');
  const profile = {
    ...base,
    corners: [
      ...base.corners.filter((v) => v.at !== corner.at),
      {
        at: corner.at,
        kind: first === 'before' ? ('foldback-before' as const) : ('foldback-after' as const),
      },
    ],
  };
  const title = 'Fold back · ' + seam.name;
  const next = trial(state, [{ pieceId: id, operation: { kind: 'allowance', profile } }], title);
  const updated = next.plan.candidate;
  const outline = shownPrecisionCut(updated, updated.pieces.find((p) => p.pieceId === id)!);
  const changed = (a: readonly Point[], b: readonly Point[]) =>
    a.some((p) => dist(p, corner.point) > before.reach && distanceToPolyline(p, b, true) > 0.05);
  const target = material(updated, id).ring;
  if (
    changed(outline, cut) ||
    changed(cut, outline) ||
    target.length !== ring.length ||
    ring.some((v, i) => dist(v.pointMm, target[i]!.pointMm) > 0.001)
  )
    throw Error('This fold changes another edge. Check the allowance profile first.');
  const after = inspect(profile, outline);
  if (after.gap > cornerFoldToleranceMm)
    throw Error('The folded edges still miss. Adjust the corner by hand.');
  return {
    next,
    title,
    seam: seamId,
    description: 'Fold gap',
    before: before.gap,
    after: after.gap,
    spans: [],
  };
}
