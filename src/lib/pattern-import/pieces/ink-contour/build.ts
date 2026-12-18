import { selfIntersects } from '../gfit/checks';
import type { FoldConstraint } from './fold-guide';
import type { BoxMm, PieceCandidate, PtMm } from '../../types';
import { bboxOf, dist, pointInPoly, signedArea } from '../geom';
import { samples } from '../guard/geometry';
import { CycleGraph, PointIndex } from './graph';
import { fragmentRing } from './fragments';
import { finishRing } from './finish';

type Path = { sizes: string[]; points: PtMm[] };
type Mark = PtMm & { size: string };
export type Outline = {
  points: PtMm[];
  source: NonNullable<PieceCandidate['contourSource']>;
};
type Input = { size: string; outer: PtMm[] };
const key = (p: PtMm) => Math.round(p.x * 10) + ',' + Math.round(p.y * 10);
const area = (p: PtMm[]) => Math.abs(signedArea(p));
const inside = (p: PtMm, b: BoxMm, r: number) =>
  p.x >= b.minX - r && p.x <= b.maxX + r && p.y >= b.minY - r && p.y <= b.maxY + r;

function nativeRing(paths: Path[], centre: PtMm, check: () => void, bad?: (p: PtMm) => boolean) {
  const grid = new PointIndex<PtMm & { id: number }>(0.3);
  const graph = new CycleGraph(centre);
  let count = 0;
  function node(p: PtMm) {
    const same = grid
      .near(p, 0.3)
      .filter((q) => dist(p, q) < 0.3)
      .sort((a, b) => a.id - b.id)[0];
    if (same) return same.id;
    grid.add({ ...p, id: count });
    return count++;
  }
  for (const { points } of paths) {
    const probe = bad ? points.filter((_, i) => i % 20 === 0) : [];
    graph.add(
      node(points[0]),
      node(points[points.length - 1]),
      bad && probe.filter(bad).length > probe.length / 2 ? 50 : 0,
      points,
    );
  }
  return graph.ring(check);
}

function outsideBand(inner?: PtMm[], outer?: PtMm[], native = false) {
  const tolerance = native ? 3 : 8;
  function boundary(ring: PtMm[] | undefined, interior: boolean) {
    if (!ring) return () => false;
    const grid = new PointIndex(
      tolerance,
      native ? ring.filter((_, i) => i % 10 === 0) : samples(ring, 3, true),
    );
    return (p: PtMm) => !grid.near(p, tolerance).length && pointInPoly(p, ring) === interior;
  }
  const low = boundary(inner, true),
    high = boundary(outer, false);
  return (p: PtMm) => low(p) || high(p);
}

function familyMarks(marks: Mark[], unnamed: PtMm[], skip?: Map<string, FoldConstraint>) {
  const grid = new PointIndex(0.4, marks),
    shared = new Map<string, PtMm>(),
    own = new Map<string, PtMm[]>();
  for (const p of marks) {
    const row = own.get(p.size) ?? [];
    row.push(p);
    own.set(p.size, row);
    const near = grid.near(p, 0.4).filter((q) => dist(p, q) < 0.4);
    if (new Set(near.map((q) => q.size)).size < 3) continue;
    const x = Math.round((near.reduce((s, q) => s + q.x, 0) * 100) / near.length) / 100;
    const y = Math.round((near.reduce((s, q) => s + q.y, 0) * 100) / near.length) / 100;
    shared.set(x + ',' + y, { x, y });
  }
  const common = [...shared.values()].sort((a, b) => a.x - b.x || a.y - b.y);
  const partners = new Map<string, PtMm[]>();
  // Search only the pens actually coincident with the current mark. Neighbouring
  // rows elsewhere in a dense size run contribute neither geometry nor work.
  const penIndices = new Map([...own].map(([size, row]) => [size, new PointIndex(4, row)]));
  return {
    own,
    build(size: string, centre: PtMm, check: () => void, bad?: (p: PtMm) => boolean) {
      const row = own.get(size) ?? [];
      if (!row.length) return;
      let other = partners.get(size);
      if (!other) {
        const nearby = new Map<string, PtMm>();
        for (const p of row) {
          const labels = new Set(grid.near(p, 0.4).map((q) => q.size));
          labels.delete(size);
          for (const label of labels) {
            for (const q of penIndices.get(label)?.near(p, 8) ?? []) nearby.set(q.x + ',' + q.y, q);
          }
        }
        other = unnamed.concat([...nearby.values()]);
        partners.set(size, other);
      }
      const fold = skip?.get(size);
      const raw = fragmentRing(
        row,
        common,
        other,
        centre,
        check,
        bad ? (p) => (bad(p) ? 50 : 0) : undefined,
        fold?.skip,
      );
      if (!raw || raw.length < 3) return;
      const ring = finishRing(raw);
      if (ring && (!fold || (fold.inside(ring) && !selfIntersects(ring)))) return ring;
    },
  };
}

export function prepareContourBuilder(layers: Map<string, PtMm[]>, paths: Path[], unnamed: PtMm[]) {
  const marks: Mark[] = [];
  for (const [size, points] of layers) {
    const seen = new Set<string>();
    for (const p of points) {
      const k = key(p);
      if (!seen.has(k)) {
        marks.push({ ...p, size });
        seen.add(k);
      }
    }
  }
  const seenPaths = new Set<string>();
  const unique = paths.filter(({ points, sizes }) => {
    if (points.length < 2) return false;
    const k = [sizes.join('|'), key(points[0]), key(points[points.length - 1]), points.length].join(
      '/',
    );
    if (seenPaths.has(k)) return false;
    seenPaths.add(k);
    return true;
  });
  return (
    inputs: Input[],
    check: () => void,
    skip?: Map<string, FoldConstraint>,
    insidePoint?: PtMm,
    searchBox?: BoxMm,
  ) => {
    const closed = inputs.filter((c) => c.outer.length >= 3);
    const result = new Map<string, Outline>();
    if (!closed.length && !(insidePoint && searchBox && inside(insidePoint, searchBox, 0)))
      return result;
    const small = closed.length
      ? closed.reduce((a, b) => (area(a.outer) <= area(b.outer) ? a : b)).outer
      : [];
    const centre =
      insidePoint ??
      small.reduce((s, p) => ({ x: s.x + p.x / small.length, y: s.y + p.y / small.length }), {
        x: 0,
        y: 0,
      });
    const box = closed.length ? bboxOf(closed.flatMap((c) => c.outer)) : searchBox!,
      order = inputs.map((c) => c.size);
    const region = (r: number) =>
      familyMarks(
        marks.filter((p) => inside(p, box, r)),
        unnamed.filter((p) => inside(p, box, r)),
        skip,
      );
    const local = unique.filter((path) =>
      path.points.some((p, i) => i % 10 === 0 && inside(p, box, 40)),
    );
    const twins = new Set(local.filter((p) => p.sizes.length > 1).flatMap((p) => p.sizes));
    function neighbours(size: string, exclude: Set<string>, rings: Map<string, Outline>) {
      const i = order.indexOf(size),
        find = (labels: string[]) =>
          labels.map((s) => (exclude.has(s) ? undefined : rings.get(s)?.points)).find(Boolean);
      return [find(order.slice(0, i).reverse()), find(order.slice(i + 1))] as const;
    }
    // A native candidate uses only whole PDF paths, with no gap edges.
    for (const size of [
      ...order.filter((s) => !twins.has(s)),
      ...order.filter((s) => twins.has(s)),
    ]) {
      const ps = local.filter((p) => p.sizes.includes(size));
      if (!ps.length) continue;
      const [inner, outer] = neighbours(size, new Set(), result);
      const points = nativeRing(
        ps,
        centre,
        check,
        twins.has(size) ? outsideBand(inner, outer, true) : undefined,
      );
      if (points && points.length >= 3) result.set(size, { points, source: 'pdf-path' });
    }
    if (result.size === order.length) return result;
    const data = region(40);
    const keys = new Map(order.map((s) => [s, new Set(data.own.get(s)?.map(key))]));
    const sharedSizes = new Set<string>();
    for (const [s, row] of keys)
      if (row.size >= 20)
        for (const [other, otherRow] of keys) {
          if (s === other) continue;
          let overlap = 0;
          for (const p of row) if (otherRow.has(p)) overlap++;
          if (overlap > 0.6 * row.size) {
            sharedSizes.add(s);
            sharedSizes.add(other);
          }
        }
    const assembled = new Map(result);
    function save(size: string, points: PtMm[] | undefined) {
      if (points && points.length >= 3) assembled.set(size, { points, source: 'printed-marks' });
    }
    for (const size of order)
      if (!result.has(size) && !sharedSizes.has(size)) save(size, data.build(size, centre, check));
    for (const size of sharedSizes)
      if (!result.has(size)) {
        const [inner, outer] = neighbours(size, sharedSizes, assembled);
        save(size, data.build(size, centre, check, outsideBand(inner, outer)));
      }
    const missing = order.filter((s) => !assembled.has(s));
    if (missing.length) {
      const wide = region(200);
      for (const size of missing) save(size, wide.build(size, centre, check));
    }
    // Frozen audit holds both single-line assumptions and odd areas rebuilt by
    // nesting. Neither is eligible to replace a fill candidate.
    const areas = order.map((s) => {
      const ring = assembled.get(s);
      return ring ? area(ring.points) : undefined;
    });
    const odd = new Set(
      order.filter((s, i) => {
        const a = areas[i];
        if (!a) return false;
        const near = areas
          .slice(Math.max(0, i - 2), i)
          .concat(areas.slice(i + 1, i + 3))
          .filter((v): v is number => v !== undefined);
        return near.length && (a < 0.9 * Math.min(...near) || a > 1.1 * Math.max(...near));
      }),
    );
    for (const s of odd)
      if (!result.has(s)) {
        const [inner] = neighbours(s, odd, assembled);
        if (!inner) continue;
        const ring = data.build(s, centre, check, outsideBand(inner));
        if (ring && area(ring) > area(assembled.get(s)!.points)) assembled.delete(s);
      }
    return assembled;
  };
}
