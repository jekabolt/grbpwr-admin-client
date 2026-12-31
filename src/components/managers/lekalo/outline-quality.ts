import { ProductionError, productionIssue } from './production-issue';
import { assertNativeMarks } from './native-marks';
import { inside, outsideSection } from './grading/containment';
import { closestOnSegment, areaOf } from 'lib/pattern-import/write/geom';
import type { WriteJob } from 'lib/pattern-import/types';
import { ringSelfIntersects } from './vendor/lib/fusing-dxf/spline';
import type { ShirtPoint } from './fixture';

export class OutlineSpacingError extends Error {
  constructor(
    readonly edge: number,
    readonly gap: number,
  ) {
    super('Two outline points are too close. Increase the distance between them.');
  }
}

const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const samplingNoiseMm = 0.0001;

// Never simplify the stored ring. Indices address notches, seams and grading stations.
export function assertPatternOutline(
  points: readonly ShirtPoint[],
  sampledSource?: readonly ShirtPoint[],
) {
  const source = sampledSource?.length === points.length ? sampledSource : undefined;
  const fail = (why: string) => {
    throw Error('An outline needs three or more distinct points and cannot cross itself. ' + why);
  };
  if (points.length < 3) fail('Missing vertices.');
  const check: ShirtPoint[] = [];
  for (const [i, p] of points.entries()) {
    const next = (i + 1) % points.length;
    const length = distance(p, points[next]!);
    const original = source ? distance(source[i]!, source[next]!) : Infinity;
    if (Number.isFinite(length) && length < Math.max(1e-8, Math.min(0.05, original / 2)))
      throw new OutlineSpacingError(i, length);
    if (!Number.isFinite(length)) fail('Check points ' + (i + 1) + ' and ' + (next + 1) + '.');
    // A sub-micron step already present on a sampled curve may double back
    // inside the DXF rounding grid. Never forgive a newly collapsed edge.
    if (
      original <= samplingNoiseMm &&
      length <= samplingNoiseMm &&
      source &&
      distance(p, source[i]!) < 1e-8 &&
      distance(points[next]!, source[next]!) < 1e-8
    )
      continue;
    check.push(p);
  }
  if (check.length < 3 || areaOf(check) < 1) fail('Area below 1 mm².');
  if (ringSelfIntersects(check)) fail('Check crossing edges.');
}

export class LayerError extends Error {
  constructor(
    message: string,
    readonly paths: ShirtPoint[][],
  ) {
    super(message);
  }
}

// Diagnostics run only after the actual validator rejected a ring. Keep the
// original endpoints so the highlight stays on the correct section at any zoom.
export function crossingPaths(ring: readonly ShirtPoint[]): ShirtPoint[][] {
  const edge = (i: number) => [ring[i]!, ring[(i + 1) % ring.length]!] as const;
  for (let i = 0; i < ring.length; i++) {
    const [a, b] = edge(i),
      prev = ring[(i + ring.length - 1) % ring.length]!;
    if (
      distance(a, b) < 1e-8 ||
      closestOnSegment(prev, a, b).d < 1e-8 ||
      closestOnSegment(b, prev, a).d < 1e-8
    )
      return [[prev, a, b], [a]];
    for (let j = i + 2; j < ring.length; j++) {
      if (!i && j === ring.length - 1) continue;
      const [c, d] = edge(j);
      if (
        Math.max(a.x, b.x) < Math.min(c.x, d.x) ||
        Math.max(a.y, b.y) < Math.min(c.y, d.y) ||
        Math.max(c.x, d.x) < Math.min(a.x, b.x) ||
        Math.max(c.y, d.y) < Math.min(a.y, b.y)
      )
        continue;
      const x = b.x - a.x,
        y = b.y - a.y,
        u = d.x - c.x,
        v = d.y - c.y,
        det = x * v - y * u;
      if (Math.abs(det) > 1e-12) {
        const t = ((c.x - a.x) * v - (c.y - a.y) * u) / det,
          s = ((c.x - a.x) * y - (c.y - a.y) * x) / det;
        if (t >= 0 && t <= 1 && s >= 0 && s <= 1)
          return [[a, b], [c, d], [{ x: a.x + x * t, y: a.y + y * t }]];
      } else {
        const touch = [a, b, c, d].find(
          (p) => closestOnSegment(p, a, b).d < 1e-8 && closestOnSegment(p, c, d).d < 1e-8,
        );
        if (touch) return [[a, b], [c, d], [touch]];
      }
    }
  }
  return [];
}

export function assertPatternLayers(
  cut: readonly ShirtPoint[],
  stitch?: readonly ShirtPoint[] | null,
) {
  for (const [label, ring] of [
    ['Cut', cut],
    ['Stitch', stitch],
  ] as const) {
    if (!ring) continue;
    try {
      assertPatternOutline(ring, ring);
    } catch (e) {
      const paths =
        e instanceof OutlineSpacingError
          ? [[ring[e.edge]!], [ring[e.edge]!, ring[(e.edge + 1) % ring.length]!]]
          : crossingPaths(ring);
      throw new LayerError(label + ' · ' + (e instanceof Error ? e.message : String(e)), paths);
    }
  }
  if (!stitch || stitch === cut) return;
  // A line can jump over a concave cut-out even with both ends inside.
  // Shared fold edges and zero allowances remain valid.
  for (const [i, p] of stitch.entries()) {
    if (!inside(p, cut, 0.02))
      throw new LayerError('Stitch line outside the cut. Check the allowance here.', [
        [p],
        [stitch[(i + stitch.length - 1) % stitch.length]!, p, stitch[(i + 1) % stitch.length]!],
      ]);
    const outside = outsideSection(p, stitch[(i + 1) % stitch.length]!, cut, 0.02);
    if (outside)
      throw new LayerError('Stitch line crosses the cut. Check the allowance here.', [
        outside,
        [outside[1]!],
      ]);
  }
}

export function assertOutputGeometry(job: WriteJob) {
  for (const piece of job.pieces)
    for (const size of piece.sizes) {
      try {
        assertPatternLayers(size.cut, size.seam);
        assertNativeMarks(size);
      } catch (e) {
        const issue = productionIssue(e);
        throw new ProductionError({
          ...issue,
          ...(e instanceof LayerError ? { paths: e.paths } : {}),
          code: issue.code === 'file' ? 'outline' : issue.code,
          pieceId: piece.sourceIdentity ?? piece.identity,
          size: size.sizeToken,
          detail: [piece.displayName || piece.identity, size.sizeToken, issue.detail].join(' · '),
        });
      }
    }
}
