import { EDGE_CORNER_TURN_DEG, outlineTurnDeg } from 'lib/fusing-dxf/edge-runs';
import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import { dist, pathOf } from 'lib/grade-map/geom';
import { closestOnPolyline, closestOnSegment, signedArea } from 'lib/pattern-import/write/geom';
import type { GradeArtwork, ShirtPoint } from '../fixture';
import { segIntersect } from 'lib/pattern-import/pieces/geom';
import { allowanceRuns } from './allowance-runs';
import { checkNotchGroups, notchSources } from './allowance-notches';
import { firstAllowanceHit, type AllowanceProfile } from '../seam-allowance';
import type { AllowanceRule } from './allowance-rule';
import { staysInside } from './containment';

type Ring = readonly ShirtPoint[];
const epsilon = 1e-6;
function tangent(a: ShirtPoint, b: ShirtPoint) {
  const d = dist(a, b);
  return { x: (b.x - a.x) / d, y: (b.y - a.y) / d };
}

function outward(t: ShirtPoint, ring: Ring) {
  const hand = Math.sign(signedArea(ring));
  return { x: hand * t.y, y: -hand * t.x };
}

function joint(ring: Ring, i: number) {
  const before = tangent(ring[(i + ring.length - 1) % ring.length], ring[i]);
  const after = tangent(ring[i], ring[(i + 1) % ring.length]);
  return { before, after, normal: outward({ x: before.x + after.x, y: before.y + after.y }, ring) };
}

const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;

// At a convex vertex a supporting outward normal must leave BOTH adjacent
// segments behind its support line. A concave joint has no such outward normal.
function supports(corner: ReturnType<typeof joint>, direction: ShirtPoint) {
  return (
    dot(corner.normal, direction) > 0 &&
    dot(corner.before, direction) >= -1e-12 &&
    dot(corner.after, direction) <= 1e-12
  );
}

// A DXF curve is made of short chords. At a shared vertex use the bisector
// of their unit normals, independent of chord length and traversal order.
// Never aim the verification ray at the mark we are trying to verify.
function station(at: ShirtPoint, sewing: Ring, cut: Ring) {
  if (closestOnPolyline(at, cut, true).d > epsilon) return;
  const { q, seg, d } = closestOnPolyline(at, sewing, true);
  if (d <= epsilon || !staysInside(at, q, cut)) return;
  const count = sewing.length;
  for (const [i, p] of sewing.entries()) {
    if (i === seg) continue;
    const other = closestOnSegment(at, p, sewing[(i + 1) % count]);
    // A neighbouring chord can clamp to an endpoint very close to q.
    // Only reject a second projection at the same minimum distance.
    if (other.d <= d + 1e-10 && dist(other.q, q) > epsilon) return;
  }
  const end = (seg + 1) % count;
  const vertex = [seg, end].find((i) => dist(q, sewing[i]) <= epsilon);
  const verified = (direction: ShirtPoint) => {
    const hit = firstAllowanceHit(q, direction, cut);
    return hit && dist(hit, at) <= 0.05;
  };
  if (vertex === undefined)
    return verified(outward(tangent(sewing[seg], sewing[end]), sewing)) ? q : undefined;
  if (outlineTurnDeg(sewing, vertex) > EDGE_CORNER_TURN_DEG) return;
  const seam = joint(sewing, vertex);
  if (verified(seam.normal)) return q;
  // Rounding a short inset chord on the offset grid can skew its normal.
  // At a corresponding cut vertex the original, unrounded chords give an
  // independent candidate. Never derive it from the mark-to-stitch vector.
  const source = cut.flatMap((p, i) => (dist(p, at) <= 1 / OFFSET_SCALE ? [i] : []));
  if (source.length !== 1 || outlineTurnDeg(cut, source[0]) > EDGE_CORNER_TURN_DEG) return;
  const edge = joint(cut, source[0]);
  if (supports(edge, edge.normal) && supports(seam, edge.normal) && verified(edge.normal)) return q;
}

export class UnmatchedAllowanceNotch extends Error {
  constructor(
    readonly index: number,
    readonly at: ShirtPoint,
    reason?: string,
  ) {
    super(
      reason ?? 'Notch ' + (index + 1) + ' cannot be matched to the stitching. Try another width.',
    );
  }
}

type NativeCut = { cut: Ring; profile?: AllowanceProfile };
function registered(rule?: AllowanceRule): NativeCut | undefined {
  if (rule?.master === 'sewing' && rule.registration?.native)
    return { cut: rule.registration.cut, profile: rule.profile };
  if (rule?.master === 'independent' && rule.reviewCut) return { cut: rule.reviewCut };
}

// A concave sampled curve can have two valid normals through a new cut
// position. Never silently change to the nearer stitch point. Prove the old
// normal still reaches the new cut first and stays on this same smooth run.
function reviewable(
  origin: Origin,
  sewing: Ring,
  cut: Ring,
  source: NativeCut,
  at: ShirtPoint,
  nearest: ShirtPoint,
) {
  const q = origin.station;
  const old = station(origin.at, sewing, source.cut);
  if (!old || !q || dist(old, q) > epsilon || dist(q, nearest) <= epsilon) return;
  const base = closestOnPolyline(q, sewing, true);
  const a = sewing[base.seg],
    b = sewing[(base.seg + 1) % sewing.length];
  if (base.d > epsilon || Math.min(dist(a, q), dist(b, q)) <= epsilon) return;
  const normal = outward(tangent(a, b), sewing);
  const target = firstAllowanceHit(q, normal, cut);
  const back = firstAllowanceHit(at, { x: -normal.x, y: -normal.y }, sewing);
  if (
    !target ||
    !back ||
    dist(target, at) > epsilon ||
    dist(back, q) > epsilon ||
    !staysInside(at, q, cut)
  )
    return;
  const other = closestOnPolyline(nearest, sewing, true);
  const edge = allowanceRuns(sewing).edges.find((e) => e.segmentIndices.includes(base.seg));
  if (!edge || !edge.segmentIndices.includes(other.seg)) return;
  const mm = source.profile
    ? source.profile.edges.find((e) => e.from === edge.from && e.to === edge.to)?.mm ??
      source.profile.defaultMm
    : origin.reviewed?.mm;
  if (!mm || Math.abs(dist(q, at) - mm) > 0.05 || Math.abs(dist(nearest, at) - mm) > 0.05) return;
  // A folded edge can come close in space but be far away along the seam.
  const path = pathOf(edge.points, false);
  const position = (p: ShirtPoint, seg: number) => {
    const i = edge.segmentIndices.indexOf(seg);
    return path!.cum[i] + dist(p, sewing[seg]);
  };
  if (
    !path ||
    path.pts.length !== edge.points.length ||
    Math.abs(position(q, base.seg) - position(nearest, other.seg)) > mm
  )
    return;
  return { at, nearest, mm };
}

function observedStation(
  at: ShirtPoint,
  sewing: Ring,
  cut: Ring,
  rule: AllowanceRule | undefined,
  index: number,
) {
  const nearest = station(at, sewing, cut);
  const origin = rule?.notchOrigins?.[index];
  if (!origin?.reviewed) return nearest;
  const proof = origin.reviewed;
  const source = registered(rule);
  if (!source || !nearest || dist(proof.nearest, nearest) > epsilon || dist(proof.at, at) > epsilon)
    return;
  const checked = reviewable(origin, sewing, cut, source, at, nearest);
  if (checked && checked.mm === proof.mm) return origin.station;
}

function checkLinks(targets: Ring, stations: Ring) {
  for (const [i, t] of targets.entries()) {
    for (let j = 0; j < i; j++) {
      if (
        dist(t, targets[j]) <= epsilon ||
        dist(stations[i], stations[j]) <= epsilon ||
        segIntersect(stations[i], t, stations[j], targets[j])
      )
        throw new UnmatchedAllowanceNotch(i, t);
    }
  }
}

export function allowanceStations(points: Ring, sewing: Ring, cut: Ring, rule?: AllowanceRule) {
  const sources = points.map((at, index) => {
    const source = observedStation(at, sewing, cut, rule, index);
    if (!source) throw new UnmatchedAllowanceNotch(index, at);
    return source;
  });
  if (rule?.notchOrigins) {
    if (rule.notchOrigins.length !== points.length) throw Error(changed);
    checkNotchGroups(rule.notchOrigins, points, cut, sources, sewing);
    if (rule.notchOrigins.some((n) => n.reviewed || n.group)) checkLinks(points, sources);
  }
  return sources;
}

export type NotchQuestion = {
  index: number;
  before: ShirtPoint;
  after: ShirtPoint;
  station: ShirtPoint;
  nearest: ShirtPoint;
  tip: ShirtPoint;
};

type Stroke = NonNullable<GradeArtwork['features']>['notches'][number];
type Origin = NonNullable<AllowanceRule['notchOrigins']>[number];
const changed = 'The cut notches changed. Review the allowance.';

// Like the source CAD marks, a straight stroke keeps its drawn direction and
// depth. Always derive both ends from the original, including after reload.
function translated(n: Stroke, origin: Origin, at: ShirtPoint): Stroke {
  const tip =
    at.x === origin.at.x && at.y === origin.at.y
      ? origin.tip
      : { x: at.x + (origin.tip.x - origin.at.x), y: at.y + (origin.tip.y - origin.at.y) };
  return { ...n, at, seg: [at, tip] };
}
function verify(n: Stroke, origin: Origin, at: ShirtPoint) {
  if (
    n.authoredGroup?.groupId !== origin.group?.groupId ||
    n.authoredGroup?.shape !== origin.group?.shape ||
    n.authoredGroup?.index !== origin.group?.index ||
    n.chord ||
    n.markId !== origin.markId ||
    n.depthMm !== origin.depthMm ||
    dist(n.at, at) > epsilon ||
    dist(n.seg[0], at) > epsilon ||
    dist(n.seg[1], translated(n, origin, at).seg[1]) > epsilon
  )
    throw Error(changed);
}

export function transferNotches(
  notches: Stroke[],
  previous: AllowanceRule | undefined,
  sewing: Ring,
  before: Ring,
  cut: Ring,
  proposed?: AllowanceRule,
) {
  const source = registered(proposed);
  const questions: NotchQuestion[] = [];
  const origins: Origin[] = previous?.notchOrigins?.map((o) => ({ ...o })) ?? notchSources(notches);
  if (origins.length !== notches.length) throw Error(changed);
  const targets: ShirtPoint[] = [];
  const raw = notches.map((n, i) => {
    const origin = origins[i];
    verify(n, origin, previous?.notchCuts?.[i] ?? origin.at);
    const observed = observedStation(n.at, sewing, before, previous, i);
    const q = origin.station ?? observed;
    if (
      !q ||
      !observed ||
      dist(observed, q) > epsilon ||
      (n.seamSourceAt && dist(n.seamSourceAt, q) > epsilon)
    )
      throw new UnmatchedAllowanceNotch(i, n.at);
    const { seg } = closestOnPolyline(q, sewing, true);
    const end = (seg + 1) % sewing.length;
    const vertex = [seg, end].find((k) => dist(q, sewing[k]) <= epsilon);
    const direction =
      vertex === undefined
        ? outward(tangent(sewing[seg], sewing[end]), sewing)
        : joint(sewing, vertex).normal;
    // A neighbouring edge can change while this stroke stays on exactly the
    // same chord. Avoid replacing a drawn position with a rounded ray hit.
    const fixed = station(origin.at, sewing, cut);
    let at = fixed && dist(fixed, q) <= epsilon ? origin.at : firstAllowanceHit(q, direction, cut);
    if (at && origin.group?.index) {
      const start = i - origin.group.index;
      const anchor = targets[start],
        first = origins[start]?.at;
      if (!anchor || !first) throw Error(changed);
      const rigid = {
        x: origin.at.x + (anchor.x - first.x),
        y: origin.at.y + (anchor.y - first.y),
      };
      if (dist(at, rigid) > epsilon)
        throw new UnmatchedAllowanceNotch(
          i,
          n.at,
          origin.group.shape === 'v'
            ? 'This width would split the V-notch tip. Try another width.'
            : 'This width would change the spacing between notch strokes. Try another width.',
        );
      at = rigid;
    }
    const reverse = at && station(at, sewing, cut);
    if (
      !at ||
      !reverse ||
      targets.some((t) => dist(t, at) <= epsilon) ||
      !staysInside(at, translated(n, origin, at).seg[1], cut)
    )
      throw new UnmatchedAllowanceNotch(i, n.at);
    origin.station = q;
    delete origin.reviewed;
    if (dist(q, reverse) > epsilon) {
      const proof = source?.profile && reviewable(origin, sewing, cut, source, at, reverse);
      if (!proof) throw new UnmatchedAllowanceNotch(i, n.at);
      origin.reviewed = proof;
      questions.push({
        index: i,
        before: n.at,
        after: at,
        station: q,
        nearest: reverse,
        tip: translated(n, origin, at).seg[1],
      });
    }
    targets.push(at);
    return translated(n, origin, origin.at);
  });
  const stations = origins.map((o) => o.station!);
  checkNotchGroups(
    origins,
    notches.map((n) => n.at),
    before,
    stations,
    sewing,
  );
  checkNotchGroups(origins, targets, cut, stations, sewing);
  if (questions.length || origins.some((o) => o.group)) checkLinks(targets, stations);
  return { origins, targets, raw, questions };
}

export function allowanceArtwork(
  art: GradeArtwork | undefined,
  sewing: Ring,
  cut: Ring,
  points?: Ring,
  stations?: Ring,
  origins?: AllowanceRule['notchOrigins'],
): GradeArtwork {
  const features = art?.features;

  if (origins && origins.length !== points?.length) throw Error(changed);
  if (!points || !stations) return { ...art, sewing };
  if (!features || features.notches.length !== points.length) throw Error(changed);
  const notches = features.notches.map((stroke, i) => {
    const origin = origins?.[i];
    const at = points[i];
    if (origin?.station && dist(origin.station, stations[i]) > epsilon) throw Error(changed);
    if (origin) verify(stroke, origin, dist(stroke.at, origin.at) <= epsilon ? origin.at : at);
    const n = origin ? translated(stroke, origin, at) : stroke;
    if (dist(n.at, at) > epsilon || !staysInside(n.seg[0], n.seg[1], cut)) throw Error(changed);
    const mark: Stroke = { ...n, seamSourceAt: stations[i] };
    if (origin?.reviewed) mark.reviewedStation = true;
    else delete mark.reviewedStation;
    return mark;
  });
  return {
    ...art,
    sewing,
    features: {
      ...features,
      notches,
      ...(features.seamAllowance && { seamAllowance: { ...features.seamAllowance, sewing, cut } }),
    },
  };
}
