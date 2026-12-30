import { edgeRunsOf, pairEdgeRuns } from 'lib/fusing-dxf/edge-runs';
import { dist, signedArea, pathOf, pointAt } from 'lib/grade-map/geom';
import { closestOnPolyline } from 'lib/pattern-import/write/geom';
import { ringStrictlyInside, ringSelfIntersects } from '../vendor/lib/fusing-dxf/spline';
import type { ShirtPoint } from '../fixture';
import type { AllowanceProfile } from '../seam-allowance';
import { allowanceRuns } from './allowance-runs';
import { hintCorners } from './hint-runs';

type Ring = readonly ShirtPoint[];
const review = 'Choose an edge with matching corners on the cut and stitching.';
const narrow =
  'This width folds the cut or moves an adjoining corner past a grading point. Try a smaller change.';
export class VaryingWidth extends Error {}
const gap = 'Check the allowance along this edge. The distance from stitching varies.';
const eps = 1e-6;
const dot = (p: ShirtPoint, q: ShirtPoint) => p.x * q.x + p.y * q.y;
const diff = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });

// An inset loses the exact shape of small corners. Preserve the DXF on
// untouched runs. Re-intersect the supporting lines of the two incident
// chords at each affected grading station instead of re-sampling the cut.
export function offsetRegisteredEdges(
  cut: Ring,
  sewing: Ring,
  mm: number,
  profile: AllowanceProfile,
) {
  if (profile.corners.length || profile.foldEdges?.length) throw Error(review);
  if (!profile.edges.length && profile.defaultMm === mm) return [...cut];
  const net = hintCorners(sewing),
    outer = hintCorners(cut);
  const paired = pairEdgeRuns(net, outer);
  const back = pairEdgeRuns(outer, net);
  const edges = allowanceRuns(sewing).edges;
  const runs = edgeRunsOf(outer),
    inner = edgeRunsOf(net);
  if (
    !paired ||
    !back ||
    paired.reversed !== back.reversed ||
    edges.length < 2 ||
    edges.length !== runs.length ||
    inner.length !== edges.length ||
    inner.some((run, i) => run.points[0].source !== edges[i].segmentIndices[0]) ||
    paired.target.some((k, i) => back.target[k] !== i)
  )
    throw Error(review);
  const steps = new Map<number, number>();
  const overrides = new Map<number, number>();
  for (const { from, to, mm: width } of profile.edges) {
    const index = edges.findIndex((e) => e.from === from && e.to === to);
    if (index < 0 || !width || overrides.has(index)) throw Error(review);
    overrides.set(index, width);
  }
  const check = edges.map((edge, index) => {
    const width = overrides.get(index) ?? profile.defaultMm;
    if (!width) throw Error(review);
    const match = runs[paired.target[index]];
    const start = match.points[0].source,
      stop = match.points.at(-1)!.source;
    const indices: number[] = [];
    for (let i = start; i !== stop; i = (i + 1) % cut.length) {
      if (steps.has(i)) throw Error(review);
      indices.push(i);
      steps.set(i, width - mm);
    }
    indices.push(stop);
    return { edge, indices, width, delta: width - mm };
  });
  if (steps.size !== cut.length) throw Error(review);
  const outline = offsetChords(cut, sewing, steps, check);
  for (const { edge, indices, width } of check) {
    if (mm === width) continue;
    const initial = indices.map((i) => cut[i]),
      result = indices.map((i) => outline[i]);
    const verify = (p: ShirtPoint) => {
      if (
        Math.abs(closestOnPolyline(p, initial, false).d - mm) > 0.05 ||
        Math.abs(closestOnPolyline(p, result, false).d - width) > 0.05
      )
        throw new VaryingWidth(gap);
    };
    for (const [i, p] of edge.points.entries()) {
      verify(p);
      if (i) verify({ x: (p.x + edge.points[i - 1].x) / 2, y: (p.y + edge.points[i - 1].y) / 2 });
    }
  }
  return outline;
}

export function offsetChords(
  cut: Ring,
  sewing: Ring,
  steps: ReadonlyMap<number, number>,
  check: { indices: number[]; delta: number }[],
) {
  const hand = Math.sign(signedArea(cut));
  const normals = cut.map((p, i) => {
    const q = cut[(i + 1) % cut.length],
      l = dist(q, p);
    if (l < eps) throw Error(narrow);
    return { x: (hand * (q.y - p.y)) / l, y: (hand * (p.x - q.x)) / l };
  });
  const outline = cut.map((p, i) => {
    const prev = (i + cut.length - 1) % cut.length;
    const left = steps.get(prev) ?? 0,
      right = steps.get(i) ?? 0;
    if (!left && !right) return p;
    const a = normals[prev],
      b = normals[i];
    if (left === right) {
      const denom = 1 + dot(a, b);
      if (denom < 0.08) throw Error(narrow);
      return { x: p.x + ((a.x + b.x) * left) / denom, y: p.y + ((a.y + b.y) * left) / denom };
    }
    const det = a.x * b.y - a.y * b.x;
    if (Math.abs(det) < 0.15) throw Error(narrow);
    return { x: p.x + (left * b.y - right * a.y) / det, y: p.y + (right * a.x - left * b.x) / det };
  });

  const reversed = (i: number) => {
    const j = (i + 1) % cut.length;
    const length = dist(cut[j], cut[i]);
    return (
      dot(diff(outline[j], outline[i]), diff(cut[j], cut[i])) <=
      Math.max(eps, Math.min(0.05, length * 0.5)) * length
    );
  };
  // Short alternating DXF chords may reverse the local mitres. Estimate
  // the normal over a symmetric interval within this run, never across its
  // corners. Reject the result unless every station and width still checks.
  for (const { indices, delta } of check) {
    if (!indices.slice(0, -1).some(reversed)) continue;
    const path = pathOf(
      indices.map((i) => cut[i]),
      false,
    );
    if (!path || path.pts.length !== indices.length) throw Error(narrow);
    for (let k = 1; k + 1 < indices.length; k++) {
      const i = indices[k],
        s = path.cum[k],
        span = Math.min(1, s, path.total - s);
      const v = diff(pointAt(path, s + span), pointAt(path, s - span));
      const len = Math.hypot(v.x, v.y);
      if (len < eps) throw Error(narrow);
      const scale = (delta * hand) / len;
      outline[i] = { x: cut[i].x + v.y * scale, y: cut[i].y - v.x * scale };
    }
  }
  if (cut.some((_, i) => reversed(i))) throw Error(narrow);
  if (ringSelfIntersects(outline) || !ringStrictlyInside(sewing, outline)) throw Error(narrow);
  return outline;
}
