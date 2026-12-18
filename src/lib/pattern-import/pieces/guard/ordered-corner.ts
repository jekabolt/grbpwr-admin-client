import { cornerOrigins, samples } from './geometry';
import type { PtMm, PieceFamily, ChainSet, SizeRun } from '../../types';
import { WorkBudget } from '../../adapters/budget';
import { arcLengths, bboxOfPts, dist, pointAt, projectOn, subPolyline } from '../grade/vec';
import { visibleSizeAxes, type GuardPage } from './pdf-ink';
import { COORD_IDENTITY_MM } from '../geom';

// Coordinate identity within one micron. This is not the ink-width tolerance.
const epsilon = COORD_IDENTITY_MM;
const reach = 12;

function prepareAxis(points: PtMm[]) {
  return { points, lengths: arcLengths(points), box: bboxOfPts(points) };
}

export function followsAxis(route: PtMm[], axis: ReturnType<typeof prepareAxis>) {
  const { points, lengths, box } = axis;
  const start = route[0];
  if (
    start.x < box.minX - epsilon ||
    start.x > box.maxX + epsilon ||
    start.y < box.minY - epsilon ||
    start.y > box.maxY + epsilon
  )
    return false;
  const a = projectOn(points, lengths, start);
  if (a.d > epsilon) return false;
  const b = projectOn(points, lengths, route[route.length - 1]);
  if (b.d > epsilon) return false;
  const offsets = arcLengths(route),
    total = offsets[offsets.length - 1];
  if (Math.abs(Math.abs(b.u - a.u) - total) > 2 * epsilon || total === 0) return false;
  const source = subPolyline(points, lengths, Math.min(a.u, b.u), Math.max(a.u, b.u));
  if (b.u < a.u) source.reverse();
  if (source.length < 2) return false;
  const positions = arcLengths(source),
    span = positions[positions.length - 1];
  // At equal fractional arc length the difference is affine between successive
  // vertices. Checking breakpoints of both paths also catches reversals and shortcuts.
  return (
    route.every(
      (p, i) => dist(p, pointAt(source, positions, (offsets[i] * span) / total)) <= epsilon,
    ) &&
    source.every(
      (p, i) => dist(p, pointAt(route, offsets, (positions[i] * total) / span)) <= epsilon,
    )
  );
}

const axes = new WeakMap<GuardPage, Map<string, ReturnType<typeof prepareAxis>[]>>();

function confirmsPrintedCorner(
  pages: GuardPage[],
  size: string,
  at: (i: number) => PtMm,
  count: number,
) {
  function arm(sign: number) {
    const points = [at(0)];
    let length = 0;
    for (let i = 1; i < count && length < reach; i++) {
      const p = at(i * sign);
      length += dist(points[points.length - 1], p);
      points.push(p);
    }
    return length >= reach ? subPolyline(points, arcLengths(points), 0, reach) : [];
  }
  const left = arm(-1),
    right = arm(1);
  if (!left.length || !right.length || left.length + right.length > count) return false;
  const route = left.reverse().concat(right.slice(1));
  const budget = new WorkBudget();
  try {
    return pages.some((page) => {
      if (!page.printedDashes?.some((k) => k.size === size)) return false;
      const { toSheet: t, widthMm, heightMm } = page.pose;
      const det = t.a * t.d - t.b * t.c,
        dx = at(0).x - t.e,
        dy = at(0).y - t.f;
      const x = (t.d * dx - t.c * dy) / det,
        y = (t.a * dy - t.b * dx) / det;
      if (!(x >= 0 && x <= widthMm && y >= 0 && y <= heightMm)) return false;
      let cache = axes.get(page);
      if (!cache) axes.set(page, (cache = new Map()));
      let paths = cache.get(size);
      if (!paths) {
        paths = visibleSizeAxes(page, size, budget, true).map(prepareAxis);
        cache.set(size, paths);
      }
      return paths.some((axis) => followsAxis(route, axis));
    });
  } catch (error) {
    if (error instanceof Error && error.name === 'InputTooLarge') return false;
    throw error;
  }
}

export function verifySelectedCorners(
  families: PieceFamily[],
  set: ChainSet,
  run: SizeRun,
  pages: GuardPage[],
): PieceFamily[] {
  return families.map((family) => ({
    ...family,
    candidates: family.candidates.map((c) => {
      if (c.outcome !== 'closed' || c.guard?.status !== 'held') return c;
      const size = run.sizes.find((s) => s.rank === c.rank);
      if (!size) return c;
      const sourcePages = size.file ? pages.filter((p) => p.pose.file === size.file) : pages;
      if (new Set(sourcePages.map((p) => p.pose.file)).size !== 1) return c;
      const label =
        set.printedInk?.find((l) => l.classId === size.classId)?.sourceLabel ?? size.label;
      let sampled: PtMm[] | undefined;
      const issues = c.guard.issues.filter((f) => {
        const origin = cornerOrigins.get(f);
        if (!origin || origin.ring !== c.outer) return true;
        sampled ??= samples(c.outer, 0.5, true);
        const ring = sampled,
          n = ring.length;
        return !confirmsPrintedCorner(
          sourcePages,
          label,
          (j) => ring[(origin.index + j + n) % n],
          n,
        );
      });
      if (issues.length === c.guard.issues.length) return c;
      return { ...c, guard: { ...c.guard, issues, status: issues.length ? 'held' : 'ready' } };
    }),
  }));
}
