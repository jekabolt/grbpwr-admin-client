import type { IRPath, PtMm, Sheet } from '../../types';
import { bboxOf, segIntersect, segNearest } from '../geom';
import { cross, dist, dot, sub, unit } from '../grade/vec';
import { PointIndex } from './graph';

const tolerance = 0.3;
const reach = 8;
type Turn = PtMm & { path: IRPath };

function follows(p: PtMm, origin: PtMm, direction: PtMm) {
  const offset = sub(p, origin);
  return dot(offset, direction) > 0 && Math.abs(cross(offset, direction)) <= tolerance;
}

function agrees(turn: Turn, a: PtMm, b: PtMm, c: PtMm, d: PtMm) {
  const hit = segNearest(turn, a, b);
  if (
    hit.u <= 0 ||
    hit.u >= 1 ||
    hit.d > tolerance ||
    dist(b, turn) <= tolerance ||
    dist(c, turn) > reach ||
    !follows(turn, c, unit(sub(c, d)))
  )
    return false;
  const incoming = unit(sub(a, turn)),
    outgoing = unit(sub(d, turn));
  const matches = (u: PtMm, w: PtMm) =>
    follows(u, turn, incoming) &&
    follows(w, turn, outgoing) &&
    dist(u, turn) >= dist(b, turn) &&
    dist(w, turn) >= dist(c, turn);
  const [u, , w] = turn.path.pts;
  return matches(u, w) || matches(w, u);
}

/** Restore a vertex only where separate visible PDF operations trace the same two legs. */
export function printedTurnRestorer(sheet: Pick<Sheet, 'styles' | 'paths'>) {
  const index = new PointIndex<Turn>(reach);
  for (const path of sheet.paths) {
    const style = sheet.styles[path.style];
    if (
      path.background ||
      path.unknownPaint ||
      path.closed ||
      path.pts.length !== 3 ||
      !style?.clip ||
      style.fill ||
      style.dash?.length ||
      style.clipPolygon ||
      style.localClipPolygon ||
      style.clipQuad ||
      Array.isArray(path.visibleEdges)
    )
      continue;
    const box = style.clip.split(':').pop()?.split(',').map(Number);
    if (
      !box ||
      box.length !== 4 ||
      !box.every(Number.isFinite) ||
      !path.pts.every((p) => p.x >= box[0] && p.y >= box[1] && p.x <= box[2] && p.y <= box[3])
    )
      continue;
    const [u, v, w] = path.pts;
    if (Math.min(dist(u, v), dist(v, w)) > 2 * tolerance) index.add({ ...v, path });
  }
  let bounds: ReturnType<typeof bboxOf>[] | undefined;
  function printedDiagonal(b: PtMm, c: PtMm) {
    bounds ??= sheet.paths.map((p) => bboxOf(p.pts));
    const mid = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 },
      dir = unit(sub(c, b));
    return sheet.paths.some((path, i) => {
      const box = bounds![i];
      if (
        path.background ||
        mid.x < box.minX - tolerance ||
        mid.x > box.maxX + tolerance ||
        mid.y < box.minY - tolerance ||
        mid.y > box.maxY + tolerance
      )
        return false;
      return path.pts.some((a, j) => {
        if (!path.closed && j + 1 === path.pts.length) return false;
        const end = path.pts[(j + 1) % path.pts.length];
        const direction = unit(sub(end, a));
        return (
          Math.abs(dot(direction, dir)) > 0.97 &&
          dot(sub(mid, a), direction) >= 0 &&
          dot(sub(mid, end), direction) <= 0 &&
          segNearest(mid, a, end).d <= tolerance
        );
      });
    });
  }
  function corroborated(turns: Turn[]) {
    for (const turn of turns) {
      const same = turns.filter(
        (t) => t.path.src.file === turn.path.src.file && t.path.src.page === turn.path.src.page,
      );
      if (
        new Set(same.map((t) => t.path.src.op)).size >= 3 &&
        new Set(same.map((t) => t.path.style)).size >= 3
      )
        return { x: turn.x, y: turn.y };
    }
  }
  return (ring: PtMm[]) => {
    let points = ring;
    const n = ring.length,
      at = (i: number) => points[(i + n) % n];
    if (n < 4) return ring;
    for (let i = 0; i < n; i++) {
      const b = at(i);
      const proposals: PtMm[] = [];
      for (const sign of [-1, 1]) {
        const a = at(i - sign),
          c = at(i + sign),
          d = at(i + 2 * sign),
          chord = dist(b, c);
        if (chord <= 2 * tolerance || chord > reach || dist(a, b) <= chord) continue;
        const turns = index.near(b, reach).filter((t) => agrees(t, a, b, c, d));
        if (turns.length < 3 || turns.some((t) => dist(t, turns[0]) > tolerance)) continue;
        const vertex = corroborated(turns);
        if (vertex && !printedDiagonal(b, c)) proposals.push(vertex);
      }
      if (proposals.length !== 1) continue;
      const v = proposals[0],
        left = at(i - 1),
        right = at(i + 1);
      const crosses = points.some((p, j) => {
        const end = at(j + 1);
        if (p === b || end === b) return false;
        return (
          (p !== left && end !== left && !!segIntersect(left, v, p, end)) ||
          (p !== right && end !== right && !!segIntersect(v, right, p, end))
        );
      });
      if (crosses) continue;
      if (points === ring) points = ring.slice();
      points[i] = v;
    }
    return points;
  };
}
