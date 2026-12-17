// Whether the file's dense shirt was cut from this pattern. After a reload the first pattern on the
// page may already carry edits (they live in the browser), so "first played" is not "unedited":
// the cut decides. Each panel's border on the dense mesh must lie on this pattern's border and back,
// within ON_CUT_M, the tolerance a moved border keeps to its new cut.
import { ON_CUT_M, type DenseMeshScene } from './dense-same-mesh';

type Point = readonly [number, number];

/** Border edges of one panel (edges of exactly one triangle), as pairs of flat points. */
function borderOf(scene: DenseMeshScene, start: number, count: number): [Point, Point][] {
  const seen = new Map<string, [number, number, number]>();
  for (const triangle of scene.triangles) {
    if (triangle[0] < start || triangle[0] >= start + count) continue;
    for (let k = 0; k < 3; k++) {
      const a = triangle[k]!;
      const b = triangle[(k + 1) % 3]!;
      const key = a < b ? `${a}:${b}` : `${b}:${a}`;
      const entry = seen.get(key);
      if (entry) entry[2]++;
      else seen.set(key, [a, b, 1]);
    }
  }
  const flat = (v: number) => scene.vertices[v]!.flat as unknown as Point;
  return [...seen.values()].filter(([, , n]) => n === 1).map(([a, b]) => [flat(a), flat(b)]);
}

function toSegment(p: Point, [a, b]: [Point, Point]) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** The farthest point of one border from the other, metres. */
function offBorder(from: [Point, Point][], to: [Point, Point][]) {
  let worst = 0;
  for (const [p] of from) {
    let best = Infinity;
    for (const segment of to) best = Math.min(best, toSegment(p, segment));
    worst = Math.max(worst, best);
  }
  return worst;
}

/** Panels whose cut differs between this pattern's scene and the file's dense shirt, with the gap in mm. */
export function denseFileOffCut(coarse: unknown, dense: unknown, toleranceM = ON_CUT_M) {
  const a = coarse as DenseMeshScene;
  const b = dense as DenseMeshScene;
  const off: { id: string; mm: number }[] = [];
  for (const panel of a.panels) {
    const other = b.panels.find(({ id }) => id === panel.id);
    if (!other) {
      off.push({ id: panel.id, mm: Infinity });
      continue;
    }
    const mine = borderOf(a, panel.vertexStart, panel.vertexCount);
    const file = borderOf(b, other.vertexStart, other.vertexCount);
    const gap = Math.max(offBorder(mine, file), offBorder(file, mine));
    if (gap > toleranceM) off.push({ id: panel.id, mm: +(gap * 1000).toFixed(2) });
  }
  if (b.panels.length !== a.panels.length) off.push({ id: 'panel count', mm: Infinity });
  return off;
}
