import type { SkipEdge } from './fold-guide';
import type { PtMm } from '../../types';
import { cross, dist, dot, sub } from '../grade/vec';
import { fitLine } from '../guard/geometry';
import { CycleGraph, PointIndex } from './graph';

function thin(points: PtMm[]) {
  const grid = new PointIndex<PtMm>(1.4),
    out: PtMm[] = [];
  for (const p of points)
    if (!grid.near(p, 1.4).some((q) => dist(p, q) < 1.4)) {
      out.push(p);
      grid.add(p);
    }
  return out;
}

function neighbours(points: PtMm[]) {
  const grid = new PointIndex(
    12,
    points.map((p, id) => ({ ...p, id })),
  );
  const picks = points.map((p) => {
    const candidates = grid
      .near(p, 12)
      .map((q) => ({ q, d: dist(p, q) }))
      .filter((c) => c.d > 0.05)
      .sort((a, b) => a.d - b.d || a.q.id - b.q.id);
    const first = candidates[0];
    if (!first) return [];
    const direction = sub(first.q, p);
    const second = candidates.find(({ q, d }) => dot(sub(q, p), direction) < -0.35 * d * first.d);
    return second ? [first.q.id, second.q.id] : [first.q.id];
  });
  const links = picks.map((ns, i) => ns.filter((j) => picks[j].includes(i)));
  for (let i = 0; i < points.length; i++) {
    const ns = links[i];
    if (ns.length !== 2) continue;
    const [a, b] = ns,
      u = sub(points[i], points[a]),
      v = sub(points[b], points[i]),
      da = dist(points[i], points[a]),
      db = dist(points[i], points[b]);
    if (dot(u, v) >= Math.cos((25 * Math.PI) / 180) * da * db) continue;
    const far = da > db ? a : b;
    links[i] = ns.filter((j) => j !== far);
    links[far] = links[far].filter((j) => j !== i);
  }
  return links;
}

function tangent(points: PtMm[], links: number[][], i: number) {
  let prev = i,
    cur = links[i][0];
  if (cur === undefined) return;
  const fit = [points[i]];
  while (cur !== undefined && fit.length < 9 && dist(points[i], points[cur]) <= 14) {
    fit.push(points[cur]);
    const next = links[cur].find((j) => j !== prev);
    if (next === undefined) break;
    prev = cur;
    cur = next;
  }
  if (fit.length === 1) fit.push(points[links[i][0]]);
  const { o, d } = fitLine(fit.length >= 4 ? fit.slice(1) : fit);
  return dot(sub(points[i], o), d) < 0 ? { x: -d.x, y: -d.y } : d;
}

/** Link each ink row independently before joining fragment ends across a pause or a corner. */
export function fragmentRing(
  own: PtMm[],
  shared: PtMm[],
  other: PtMm[],
  centre: PtMm,
  check: () => void,
  penalty?: (p: PtMm) => number,
  skip?: SkipEdge,
) {
  const named = thin(own);
  if (!named.length) return;
  const ownLinks = neighbours(named);
  const stops = new PointIndex(
    8,
    named.filter((_, i) => ownLinks[i].length <= 1),
  );
  const extra = thin([...shared, ...other.filter((p) => stops.near(p, 8).length)]);
  const points = named.concat(extra),
    n = named.length;
  const links = ownLinks.concat(neighbours(extra).map((ns) => ns.map((i) => i + n)));
  const graph = new CycleGraph(centre),
    grid = new PointIndex(
      15,
      points.map((p, id) => ({ ...p, id })),
    );
  function add(i: number, j: number, cost: number, corner?: PtMm) {
    const p = points[i],
      q = points[j];
    if (skip?.(p, q)) return;
    graph.add(
      i,
      j,
      cost + (penalty?.({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 }) ?? 0),
      corner ? [p, corner, q] : [p, q],
    );
  }
  for (let i = 0; i < points.length; i++) {
    for (const j of links[i]) {
      if (j <= i) continue;
      const d = dist(points[i], points[j]);
      let turn = 0;
      for (const [a, b] of [
        [i, j],
        [j, i],
      ])
        for (const k of links[a]) {
          if (b === k) continue;
          const u = sub(points[a], points[k]),
            v = sub(points[b], points[a]);
          turn = Math.max(turn, Math.abs(cross(u, v)) / (Math.hypot(u.x, u.y) * d));
        }
      add(i, j, (i < n ? 0.01 : 0.15) * d + 1.5 * d * (d > 3 ? turn : Math.max(0, turn - 0.2)));
    }
    for (const q of grid.near(points[i], 2.5))
      if (q.id > i && i < n === q.id < n && !links[i].includes(q.id))
        add(i, q.id, (i < n ? 0.01 : 0.15) * dist(points[i], q));
  }
  const ends = points.map((_, i) => (links[i].length <= 1 ? tangent(points, links, i) : undefined));
  for (let i = 0; i < points.length; i++) {
    if (links[i].length > 1) continue;
    const p = points[i],
      t = ends[i];
    for (const q of grid.near(p, 45)) {
      const j = q.id;
      if (j === i || links[i].includes(j)) continue;
      const v = sub(q, p),
        d = dist(p, q),
        along = t ? dot(v, t) : 0,
        lat = t ? Math.abs(cross(v, t)) : 0;
      if (links[j].length <= 1) {
        if (i >= j) continue;
        const u = ends[j];
        if (t && u) {
          if (dot(t, u) < -0.9 && along > 0 && lat < 1.5) {
            add(i, j, d);
            continue;
          }
          const den = cross(t, u),
            a = cross(v, u) / den,
            b = cross(v, t) / den;
          if (Math.abs(den) > 0.3 && a >= -1 && a <= 30 && b >= -1 && b <= 30) {
            add(i, j, 0.3 * (Math.abs(a) + Math.abs(b)) + 0.2, {
              x: p.x + a * t.x,
              y: p.y + a * t.y,
            });
            continue;
          }
        }
        if (d < 15) add(i, j, 3 * d);
      } else if (t && along > 0 && along <= 25 && lat < 1.2) add(i, j, 0.3 * along + 2 * lat + 0.2);
      else if (d <= 6) add(i, j, d + 0.2);
    }
  }
  return graph.ring(check);
}
