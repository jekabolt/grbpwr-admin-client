import { ProductionError, productionIssue } from './production-issue';
import { assertNativeMarks } from './native-marks';
import { areaOf } from 'lib/pattern-import/write/geom';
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
      throw Error(label + ' · ' + (e instanceof Error ? e.message : String(e)));
    }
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
          code: issue.code === 'file' ? 'outline' : issue.code,
          pieceId: piece.identity,
          size: size.sizeToken,
          detail: [piece.displayName || piece.identity, size.sizeToken, issue.detail].join(' · '),
        });
      }
    }
}
