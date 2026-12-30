import { lerp } from 'lib/grade-map/geom';
import { closestOnSegment } from 'lib/pattern-import/write/geom';
import type { ShirtPoint } from '../fixture';

type Path = readonly ShirtPoint[];
type Foot = ReturnType<typeof closestOnSegment> & { edge: number; point: ShirtPoint };
type Box = {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  left?: Box;
  right?: Box;
  start: number;
  end: number;
};

// Contiguous runs keep adjacent edges together without duplicating long edges in a grid.
function projection(path: Path, closed: boolean) {
  const n = path.length;
  function bounds(start: number, end: number): Box {
    if (end - start <= 8) {
      let minX = Infinity,
        minY = Infinity,
        maxX = -Infinity,
        maxY = -Infinity;
      for (let i = start; i <= end; i++) {
        const p = path[i % n];
        minX = Math.min(minX, p.x);
        minY = Math.min(minY, p.y);
        maxX = Math.max(maxX, p.x);
        maxY = Math.max(maxY, p.y);
      }
      return { start, end, minX, minY, maxX, maxY };
    }
    const mid = Math.floor((start + end) / 2);
    const a = bounds(start, mid),
      b = bounds(mid, end);
    return {
      start,
      end,
      left: a,
      right: b,
      minX: Math.min(a.minX, b.minX),
      minY: Math.min(a.minY, b.minY),
      maxX: Math.max(a.maxX, b.maxX),
      maxY: Math.max(a.maxY, b.maxY),
    };
  }
  const root = bounds(0, closed ? n : n - 1);
  const at = (p: ShirtPoint, edge: number) => closestOnSegment(p, path[edge], path[(edge + 1) % n]);
  function foot(point: ShirtPoint): Foot {
    let d = Infinity,
      edge = 0,
      t = 0,
      q = point;
    function lower(b: Box) {
      const x = Math.max(b.minX - point.x, 0, point.x - b.maxX),
        y = Math.max(b.minY - point.y, 0, point.y - b.maxY);
      return x * x + y * y;
    }
    function visit(b: Box) {
      if (b.left && b.right) {
        const l = lower(b.left),
          r = lower(b.right);
        if (l <= r) {
          if (l <= d * d) visit(b.left);
          if (r <= d * d) visit(b.right);
        } else {
          if (r <= d * d) visit(b.right);
          if (l <= d * d) visit(b.left);
        }
        return;
      }
      for (let i = b.start; i < b.end; i++) {
        const c = at(point, i);
        if (c.d < d) {
          d = c.d;
          edge = i;
          t = c.t;
          q = c.q;
        }
      }
    }
    visit(root);
    return { point, d, q, t, edge };
  }
  return { foot, at };
}

// A distance to ONE segment is convex along a straight interval. Its larger
// endpoint distance bounds the entire interval, even when the closest edge
// changes inside it. Split only intervals whose bound can still change the result.
function directed(path: Path, other: Path, closed: boolean, limit: number) {
  const { foot, at } = projection(other, closed);
  const ends = path.map(foot);
  let peak = ends[0],
    segment = 0,
    fraction = 0,
    upper = 0;
  function record(hit: Foot, i: number, f: number) {
    if (hit.d > peak.d) {
      peak = hit;
      segment = i;
      fraction = f;
    }
  }
  ends.forEach((v, i) =>
    record(
      v,
      !closed && i === path.length - 1 ? i - 1 : i,
      !closed && i === path.length - 1 ? 1 : 0,
    ),
  );
  function scan(i: number, a: Foot, b: Foot, u: number, v: number, depth: number) {
    const m = (u + v) / 2;
    const mid = foot(lerp(a.point, b.point, 0.5));
    record(mid, i, m);
    const bound = Math.min(
      Math.max(a.d, at(b.point, a.edge).d),
      Math.max(b.d, at(a.point, b.edge).d),
      Math.max(at(a.point, mid.edge).d, at(b.point, mid.edge).d),
    );
    if ((bound <= peak.d + 1e-6 && (peak.d > limit || bound <= limit + 1e-10)) || depth >= 50) {
      upper = Math.max(upper, bound);
      return;
    }
    scan(i, a, mid, u, m, depth + 1);
    scan(i, mid, b, m, v, depth + 1);
  }
  for (let i = 0; i < ends.length - (closed ? 0 : 1); i++)
    scan(i, ends[i], ends[(i + 1) % ends.length], 0, 1, 0);
  if (!Number.isFinite(upper) || upper > peak.d + 1.01e-6)
    throw new Error('Unable to verify the outline within the requested precision.');
  return {
    mm: peak.d,
    upper: Math.max(upper, peak.d),
    at: peak.point,
    nearest: peak.q,
    segment,
    fraction,
    opposite: peak.edge,
  };
}

export function outlineDistance(project: Path, file: Path, limit: number, closed = true) {
  for (const path of [project, file]) {
    if (
      path.length < (closed ? 3 : 2) ||
      path.some((p) => !Number.isFinite(p.x) || !Number.isFinite(p.y))
    )
      throw new Error('Incomplete or invalid outline.');
  }
  const fromProject = directed(project, file, closed, limit);
  const fromFile = directed(file, project, closed, limit);
  const max = Math.max(fromProject.mm, fromFile.mm);
  const within = Math.max(fromProject.upper, fromFile.upper) <= limit + 1e-10;
  return { fromProject, fromFile, max, within, limit };
}
