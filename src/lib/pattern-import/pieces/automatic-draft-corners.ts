import type { PtMm } from '../types';
import type { CornerBase } from './ink-contour/corner';
import { segNearest } from './geom';
import { bumpsOf } from './gfit/notch-bumps';
import { arcLengths, cross, dist, pointAt, projectOn, sub } from './grade/vec';
import type { prepareGuard } from './guard';
import { fitLine } from './guard/geometry';
import { CUT_TOLERANCE_MM } from './operator-cut';
import { simpleOuterRing } from './shared-outline';

// Keep both boundary points on the original edges. Only the arc between them changes.
function cornerWindow(points: PtMm[], vertex: PtMm) {
  const ring = [...points, points[0]];
  const lengths = arcLengths(ring);
  const length = lengths[lengths.length - 1];
  if (length <= 30) return;
  const centre = projectOn(ring, lengths, vertex).u;
  const at = (delta: number) => pointAt(ring, lengths, (centre + delta + length) % length);
  const replace = () => {
    const side = (sign: number) =>
      fitLine(Array.from({ length: 23 }, (_, j) => at(sign * (4 + j / 2))));
    const a = side(-1),
      b = side(1);
    const den = cross(a.d, b.d);
    if (Math.abs(den) < Math.sin(Math.PI / 9)) return;
    const t = cross(sub(b.o, a.o), b.d) / den;
    const apex = { x: a.o.x + t * a.d.x, y: a.o.y + t * a.d.y };
    const kept = points
      .map((p, i) => ({ p, u: (lengths[i] - centre + length) % length }))
      .filter(({ u }) => u > 4 && u < length - 4)
      .sort((a, b) => a.u - b.u);
    return [at(-4), apex, at(4), ...kept.map(({ p }) => p)];
  };
  return { at, replace };
}

export function correctedDraftCorner(
  base: CornerBase,
  label: string,
  judge: ReturnType<typeof prepareGuard>,
) {
  const issues = base.guard.issues;
  if (!issues.length || !issues.every((i) => i.kind.startsWith('corner_'))) return;
  const bumps = bumpsOf(base.points).map((b) => [...b.bump, b.bump[0]]);
  for (const issue of issues) {
    const window = cornerWindow(base.points, issue.at);
    if (!window) return;
    for (let i = 0; i <= 32; i++) {
      const p = window.at(-4 + i / 4);
      if (
        bumps.some((b) =>
          b.some((q, j) => j > 0 && segNearest(p, b[j - 1], q).d <= CUT_TOLERANCE_MM),
        )
      )
        return;
    }
  }
  let points = base.points;
  for (const issue of issues) {
    const changed = cornerWindow(points, issue.at)?.replace();
    if (!changed) return;
    points = changed.filter((p, i) => dist(p, changed[(i + 1) % changed.length]) > 1e-9);
  }
  if (simpleOuterRing(points) && judge(points, label).status === 'ready') return points;
}
