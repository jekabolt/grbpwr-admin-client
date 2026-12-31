import { dist, lerp, pathOf, pointAt, signedArea } from 'lib/grade-map/geom';
import type { Station } from './contour-geometry';
import type { ShirtPoint as Point } from './fixture';

export class GradeMatchError extends Error {
  constructor(
    message: string,
    readonly indices: number[],
  ) {
    super(message);
  }
}

// Transfer displacement, never coordinates. Only common material IDs establish
// correspondence. Sampling density and the first station can vary by size.
export function matchSizeStations(
  before: readonly Station[],
  after: readonly Station[],
  peer: readonly Station[],
) {
  const fail = (...indices: number[]) => {
    throw new GradeMatchError(
      (before.length === peer.length ? '' : 'Different point count. ') +
        'Material anchors differ. ' +
        (indices.length
          ? 'Match the highlighted section in Grading Studio.'
          : 'Check point order in Grading Studio.'),
      indices,
    );
  };
  const ids = (r: readonly Station[]) => new Map(r.map((v, i) => [v.vertexId, i]));
  const source = ids(before),
    target = ids(peer);
  if (
    source.size !== before.length ||
    target.size !== peer.length ||
    before.length !== after.length ||
    before.some((v, i) => after[i]?.vertexId !== v.vertexId)
  )
    return fail();
  const anchors = before.filter((v) => target.has(v.vertexId));
  const xy = (r: readonly Station[]) => r.map((v) => v.pointMm);
  if (anchors.length < 3 || signedArea(xy(before)) * signedArea(xy(peer)) <= 0) return fail();
  const span = (ring: readonly Station[], a: number, b: number) => {
    const part = a < b ? ring.slice(a, b + 1) : [...ring.slice(a), ...ring.slice(0, b + 1)];
    const arc = pathOf(xy(part), false);
    if (!arc || arc.pts.length !== part.length || !arc.total) return fail();
    return { arc, part };
  };
  const old: Station[] = Array(peer.length),
    moved: Station[] = Array(peer.length);
  const extra: number[] = [];
  let visited = 0;
  for (const [k, v] of anchors.entries()) {
    const last = anchors[(k + 1) % anchors.length]!.vertexId;
    const i = source.get(v.vertexId)!,
      j = source.get(last)!;
    const start = target.get(v.vertexId)!,
      end = target.get(last)!;
    const a = span(before, i, j),
      b = span(peer, start, end);
    visited += b.part.length - 1;
    if (visited > peer.length || b.part.slice(1, -1).some((p) => source.has(p.vertexId)))
      return fail(start, end);
    // Bound a re-sampling to the same edge. An unpaired corner must never be
    // replaced with a nearby point, even when the overall shape is similar.
    for (const segment of [a, b]) {
      const { arc, part } = segment;
      if (part.length === 2) continue;
      for (let l = 1; l < part.length - 1; l++) {
        const fraction = arc.cum[l]! / arc.total;
        if (dist(part[l]!.pointMm, lerp(part[0]!.pointMm, part.at(-1)!.pointMm, fraction)) > 0.05)
          return fail(start, end);
        if (
          segment === a &&
          dist(
            after[(i + l) % before.length]!.pointMm,
            lerp(after[i]!.pointMm, after[j]!.pointMm, fraction),
          ) > 0.05
        )
          return fail(start, end);
      }
    }
    for (let n = 0; n < b.part.length - 1; n++) {
      const index = (start + n) % peer.length,
        t = b.arc.cum[n]! / b.arc.total;
      const vertexId = peer[index]!.vertexId;
      if (n) extra.push(index);
      old[index] = { vertexId, pointMm: n ? pointAt(a.arc, t * a.arc.total) : v.pointMm };
      moved[index] = { vertexId, pointMm: lerp(after[i]!.pointMm, after[j]!.pointMm, t) };
    }
  }
  if (visited !== peer.length) return fail();
  return { old, moved, extra, anchors: anchors.length };
}

export function markerOnGrade(before: readonly Station[], target: readonly Station[]) {
  const names = new Set(before.map((v) => v.vertexId));
  const missing = target.filter((p) => !names.has(p.vertexId));
  const points: Point[] = missing.map((v) => v.pointMm);
  if (!points.length) {
    const peers = new Set(target.map((p) => p.vertexId));
    before.forEach((v, i) => {
      if (peers.has(v.vertexId)) return;
      for (const dir of [-1, 1]) {
        for (let l = 1; l < before.length; l++) {
          const name = before[(i + dir * l + before.length) % before.length]!.vertexId;
          const ref = target.find((p) => p.vertexId === name);
          if (ref) {
            points.push(ref.pointMm);
            break;
          }
        }
      }
    });
  }
  return points;
}

// A cut-only size has no vertex identities. Only recover a unique cyclic order
// of the same corners. The stricter span check above then validates every sample.
export function matchCutSamples(
  before: readonly Station[],
  after: readonly Station[],
  peer: Point[],
  normalize: (p: Point[]) => Point[],
) {
  const corners = (ring: Point[]) =>
    ring.flatMap((p, i) => {
      const a = ring[(i + ring.length - 1) % ring.length]!,
        b = ring[(i + 1) % ring.length]!;
      const length = dist(a, b);
      return length > 0 && dist(p, lerp(a, b, dist(a, p) / length)) <= 0.05 ? [] : [i];
    });
  const a = before.map((v) => v.pointMm);
  const x = corners(a),
    y = corners(peer),
    u = normalize(a),
    v = normalize(peer);
  const fail = () => {
    const unmatched = y.filter((j) => !x.some((i) => dist(u[i]!, v[j]!) < 0.08));
    throw new GradeMatchError(
      (a.length === peer.length ? '' : 'Different point count. ') +
        'Check the corners and direction in Grading Studio.',
      unmatched,
    );
  };
  if (x.length < 3 || x.length !== y.length) return fail();
  let start = -1;
  for (let i = 0; i < y.length; i++) {
    if (x.every((k, j) => dist(u[k]!, v[y[(j + i) % y.length]!]!) < 0.08)) {
      if (start !== -1) return fail();
      start = i;
    }
  }
  if (start < 0) return fail();
  const anchors = new Map(
    x.map((index, j) => [y[(j + start) % y.length]!, before[index]!.vertexId]),
  );
  const used = new Set(before.map((p) => p.vertexId));
  const other = peer.map((pointMm, i) => {
    let sample = 'sample:' + i;
    while (used.has(sample)) sample = ':' + sample;
    return { pointMm, vertexId: anchors.get(i) ?? sample };
  });
  return matchSizeStations(before, after, other);
}
