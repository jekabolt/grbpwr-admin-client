import { pairEdgeRuns, edgeRunsOf, type EdgePoint } from 'lib/fusing-dxf/edge-runs';

const runs = new WeakMap<readonly EdgePoint[], ReturnType<typeof hintRuns>>();
export function outlineRuns(points: readonly EdgePoint[]) {
  const result = runs.get(points) ?? hintRuns(points);
  runs.set(points, result);
  return result;
}

// A one-cell jog on the 0.001 mm offset grid can turn through 45° twice.
// Ignore those steps only when finding corners. Measure and highlight every
// original chord, including the ones spanning the start of the closed ring.
export function hintCorners(points: readonly EdgePoint[]) {
  const close = (a: EdgePoint, b: EdgePoint) => Math.hypot(a.x - b.x, a.y - b.y) < 0.002;
  const samples: (EdgePoint & { source: number })[] = [];
  points.forEach((p, source) => {
    if (!samples.length || !close(samples[samples.length - 1], p))
      samples.push({ x: p.x, y: p.y, source });
  });
  while (samples.length > 1 && close(samples[0], samples[samples.length - 1])) samples.pop();
  return samples;
}

export function hintRuns(
  points: readonly EdgePoint[],
  samples = hintCorners(points),
): { points: EdgePoint[] }[] {
  if (samples.length < 3) return edgeRunsOf(points);
  return edgeRunsOf(samples).map((run) => {
    const start = run.points[0].source;
    const end = run.points[run.points.length - 1].source;
    return {
      points:
        start < end
          ? points.slice(start, end + 1)
          : [...points.slice(start), ...points.slice(0, end + 1)],
    };
  });
}

// The two columns may represent two different sizes or two versions of one size.
// Match only the same boundary type on the same inspected piece, in both directions.
export function correspondingRuns(left: readonly EdgePoint[], right: readonly EdgePoint[]) {
  const a = hintCorners(left),
    b = hintCorners(right);
  if (a.length < 3 || b.length < 3) return;
  const forward = pairEdgeRuns(a, b);
  if (!forward) return;
  const reverse = pairEdgeRuns(b, a);
  if (!reverse || forward.target.some((j, i) => reverse.target[j] !== i)) return;
  const from = hintRuns(left, a),
    to = hintRuns(right, b);
  return forward.target.map(
    (j, i) =>
      [from[i].points, forward.reversed ? [...to[j].points].reverse() : to[j].points] as const,
  );
}
