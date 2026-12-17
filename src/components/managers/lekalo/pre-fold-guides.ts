import { pathOf, pointAt, type Path as Arc } from 'lib/grade-map/geom';
import type { ShirtPoint } from './fixture';

type Path = readonly ShirtPoint[];
const gap = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
// Use the same endpoint precision as the Fold tool. Match the closest continuation
// first so that parallel paths passing through a common construction point stay separate.
export function preFoldGuides(raw: readonly Path[]) {
  return tracedGuides(raw).map((g) => g.path);
}

// RUL expansion preserves source entities in each block. Joining them
// can change the order of the visible guides. Keep the signed sequence
// of source entities so a turn cannot move to an unrelated line.
function tracedGuides(raw: readonly Path[]) {
  const clean = raw
    .map((path) => path.filter((p, i) => !i || gap(p, path[i - 1]!) > 0))
    .map((path, i) => ({ path, parts: [i + 1] }))
    .filter(({ path }) => path.length > 1);
  const paths = clean.map((g) => g.path);
  const parts = clean.map((g) => g.parts);
  const oriented = (i: number, reverse: boolean) =>
    reverse ? [...parts[i]!].reverse().map((n) => -n) : parts[i]!;
  while (true) {
    let best:
      | { i: number; j: number; path: ShirtPoint[]; parts: number[]; distance: number; cos: number }
      | undefined;
    for (const [i, p] of paths.entries())
      for (let j = i + 1; j < paths.length; j++) {
        const q = paths[j]!;
        for (const a of [p, [...p].reverse()])
          for (const b of [q, [...q].reverse()]) {
            const end = a.at(-1)!,
              start = b[0]!,
              prev = a.at(-2)!,
              next = b[1]!;
            const distance = gap(end, start);
            if (distance >= 0.1) continue;
            const cos =
              ((end.x - prev.x) * (next.x - start.x) + (end.y - prev.y) * (next.y - start.y)) /
              (gap(end, prev) * gap(start, next));
            if (
              cos <= 0 ||
              (best &&
                (distance > best.distance || (distance === best.distance && cos <= best.cos)))
            )
              continue;
            best = {
              i,
              j,
              distance,
              cos,
              parts: [...oriented(i, a !== p), ...oriented(j, b !== q)],
              path: [
                ...a.slice(0, -1),
                { x: (end.x + start.x) / 2, y: (end.y + start.y) / 2 },
                ...b.slice(1),
              ],
            };
          }
      }
    if (!best) break;
    parts[best.i] = best.parts;
    parts.splice(best.j, 1);
    paths[best.i] = best.path;
    paths.splice(best.j, 1);
  }
  return paths
    .map((p, i) => {
      const a = p[0]!,
        b = p.at(-1)!;
      const reverse = Math.abs(b.x - a.x) > Math.abs(b.y - a.y) ? b.x < a.x : b.y < a.y;
      return { path: reverse ? [...p].reverse() : p, parts: oriented(i, reverse) };
    })
    .filter((p, i, all) => !all.slice(0, i).some((q) => sameGuide(p.path, q.path)));
}

export function gradedGuide(source: readonly Path[], target: readonly Path[], path: Path) {
  if (source.length !== target.length) return;
  const guide = tracedGuides(source).find((g) => sameGuide(g.path, path));
  if (!guide) return;
  const key = guide.parts.join('/');
  return tracedGuides(target).find((g) => g.parts.join('/') === key)?.path;
}
export function sameGuide(p: Path, q: Path) {
  if (p.length < 2 || q.length < 2 || gap(p[0]!, q[0]!) >= 0.1 || gap(p.at(-1)!, q.at(-1)!) >= 0.1)
    return false;
  const a = pathOf(p, false);
  const b = pathOf(q, false);
  // Between successive stations of either path the difference is linear.
  // Checking both sets catches extra bends, but allows a different split.
  const follows = (u: Arc, v: Arc) =>
    u.pts.every((pt, i) => gap(pt, pointAt(v, (u.cum[i]! / u.total) * v.total)) < 0.1);
  return !!a && !!b && follows(a, b) && follows(b, a);
}

// A nearby DXF line is a pick target, not a replacement for the mark.
// Each operation owns its precise points even if two marks are close.
export function withSavedGuides<T>(
  guides: readonly Path[],
  operations: readonly T[],
  pathOfMark: (mark: T) => Path,
) {
  const lines: { path: Path; saved?: T }[] = guides
    .filter((path) => path.length >= 2)
    .map((path) => ({ path }));
  for (const saved of operations) {
    const path = pathOfMark(saved);
    if (path.length < 2) continue;
    const at = lines.findIndex((l) => !l.saved && sameGuide(l.path, path));
    if (at >= 0) lines[at] = { path, saved };
    else lines.push({ path, saved });
  }
  return lines;
}

// A double turn uses two guides with the same shape. Their locations
// are independent of the distance to the edges of either panel.
export function guideTranslation(outer: Path, inner: Path) {
  if (outer.length < 2 || inner.length < 2) return;
  for (const reversed of [false, true]) {
    const path = reversed ? [...inner].reverse() : inner;
    const x = path[0]!.x - outer[0]!.x,
      y = path[0]!.y - outer[0]!.y;
    if (
      sameGuide(
        outer,
        path.map((p) => ({ x: p.x - x, y: p.y - y })),
      )
    )
      return { x, y, reversed };
  }
}

// A double fold rotates both full panels. A guide may stop at a marking
// before the seam. Continue each end tangent to its first crossing so
// that sampling, rest angles and the initial pose use the same section.
export function pairedFoldSpan(path: Path, contour: Path): Path {
  if (path.length < 2) return path;
  function end(p: ShirtPoint, q: ShirtPoint) {
    const dx = p.x - q.x,
      dy = p.y - q.y;
    let first = Infinity;
    for (const [i, a] of contour.entries()) {
      const b = contour[(i + 1) % contour.length]!;
      const ex = b.x - a.x,
        ey = b.y - a.y;
      const det = dx * ey - dy * ex;
      if (!det) continue;
      const t = ((a.x - p.x) * ey - (a.y - p.y) * ex) / det;
      const u = ((a.x - p.x) * dy - (a.y - p.y) * dx) / det;
      if (u >= 0 && u <= 1 && t >= 0) first = Math.min(first, t);
    }
    if (!Number.isFinite(first) || first * gap(p, q) < 0.1) return [];
    return [{ x: p.x + first * dx, y: p.y + first * dy }];
  }
  return [...end(path[0]!, path[1]!), ...path, ...end(path.at(-1)!, path.at(-2)!)];
}
