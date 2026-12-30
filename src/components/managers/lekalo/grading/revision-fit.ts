import { corrOf, fwdU } from 'lib/grade-map/corr';
import { dist, lerp, mod, pathOf, pointAt, signedArea } from 'lib/grade-map/geom';
import type { ShirtPoint } from '../fixture';

type Outline = readonly ShirtPoint[];
export const revisionToleranceMm = 0.05;

// Keep the local stations so all anchor witnesses, allowance bindings and
// dependencies remain addressable. Verify the approximation against every
// incoming segment; a new corner must not silently disappear.
export function fitRevision(source: Outline, target: Outline, pairs: [number, number][]) {
  const b = pathOf(source, true),
    z = pathOf(target, true);
  if (
    !b ||
    !z ||
    b.pts.length !== source.length ||
    z.pts.length !== target.length ||
    pairs.length < 3 ||
    new Set(pairs.map(([i]) => i)).size !== pairs.length ||
    new Set(pairs.map(([, j]) => j)).size !== pairs.length ||
    pairs.some(([i, j]) => !source[i] || !target[j])
  )
    return;
  const reverseBase = signedArea(source) < 0;
  const reverseNext = signedArea(target) < 0;
  const anchors = pairs.map(([i, j]) => ({
    s: b.cum[reverseBase ? source.length - 1 - i : i],
    t: z.cum[reverseNext ? target.length - 1 - j : j],
  }));
  const corr = corrOf(b, z, anchors, null);
  if (!corr) return;
  const knots = b.cum.map((s) => fwdU(corr, s));
  const points = knots.map((t) => pointAt(z, t));
  let mm = 0;
  let peak = 0;
  // Both curves are linear between the union of the two sets of knots.
  // The maximum norm of their difference on one such interval occurs at
  // an endpoint. At our sampled knots it is zero by construction.
  for (let i = 0; i < z.pts.length; i++) {
    const t = knots[0] + mod(z.cum[i] - knots[0], z.total);
    let lo = 0,
      hi = knots.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (knots[mid] <= t) lo = mid;
      else hi = mid;
    }
    const span = knots[hi] - knots[lo];
    if (span <= 1e-8) return;
    const d = dist(lerp(points[lo], points[hi], (t - knots[lo]) / span), z.pts[i]);
    if (d > mm) {
      mm = d;
      peak = reverseNext ? z.pts.length - 1 - i : i;
    }
  }
  const outline = points.slice(0, -1);
  if (reverseBase) outline.reverse();
  if (pairs.some(([i, j]) => dist(outline[i], target[j]) > 1e-6)) return;
  return { outline, mm, peak, vertices: target.length };
}
