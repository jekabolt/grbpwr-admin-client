import { distanceToPolyline } from 'lib/grade-map/geom';
import {
  edgeFinishCatalog,
  projectEdgeFinishes,
  type AllowanceJoin,
  type ShirtEdgeFinish,
} from './edge-finishing';
import type { ShirtPoint } from './fixture';
import {
  allowanceJoinPoints,
  allowanceWidths,
  foldSegments,
  type AllowanceProfile,
} from './seam-allowance';

type Station = { vertexId: string; pointMm: ShirtPoint };
type Ring = readonly Station[];
type Fold = { a: ShirtPoint; b: ShirtPoint };

const minus = (a: ShirtPoint, b: ShirtPoint) => ({ x: a.x - b.x, y: a.y - b.y });
const dot = (a: ShirtPoint, b: ShirtPoint) => a.x * b.x + a.y * b.y;
const gap = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);

/** Cloth the finish itself needs beyond the stitch line. */
export const finishDepth = ({ kind, widthMm }: Pick<ShirtEdgeFinish, 'kind' | 'widthMm'>) =>
  widthMm * (edgeFinishCatalog[kind].turns || 1);

function middleOf(run: readonly ShirtPoint[]) {
  const lengths = run.slice(1).map((point, i) => gap(point, run[i]!));
  let left = lengths.reduce((sum, value) => sum + value, 0) / 2;
  for (const [i, length] of lengths.entries()) {
    if (left <= length && length > 0) {
      const a = run[i]!,
        b = run[i + 1]!;
      return { x: a.x + ((b.x - a.x) * left) / length, y: a.y + ((b.y - a.y) * left) / length };
    }
    left -= length;
  }
  return run[0]!;
}

/** Segments of another outline running beside the same stretch of edge. */
export function segmentsBeside(run: readonly ShirtPoint[], ring: Ring): number[] {
  const count = ring.length;
  const walk = (from: number, to: number) => {
    const indices = [];
    let i = from;
    do {
      indices.push(i);
      i = (i + 1) % count;
    } while (i !== to);
    return indices;
  };
  if (gap(run[0]!, run.at(-1)!) < 1e-6) return walk(0, 0);
  const nearest = (point: ShirtPoint) =>
    ring.reduce(
      (best, { pointMm }, i) => (gap(pointMm, point) < gap(ring[best]!.pointMm, point) ? i : best),
      0,
    );
  const start = nearest(run[0]!),
    end = nearest(run.at(-1)!);
  const middle = middleOf(run);
  const away = (indices: readonly number[]) =>
    Math.min(
      ...indices.map((i) =>
        distanceToPolyline(middle, [ring[i]!.pointMm, ring[(i + 1) % count]!.pointMm], false),
      ),
    );
  if (start === end) {
    const all = walk(0, 0);
    return [all.reduce((best, i) => (away([i]) < away([best]) ? i : best))];
  }
  const ahead = walk(start, end),
    behind = walk(end, start);
  return away(ahead) <= away(behind) ? ahead : behind;
}

/** Edge finishes name the outline as drawn; an allowance is laid from the stitch line. */
export function finishesOnStations(
  vertices: Ring,
  stations: Ring,
  finishes: readonly ShirtEdgeFinish[],
): readonly ShirtEdgeFinish[] {
  if (new Set(finishes.map((f) => f.from)).size !== finishes.length)
    throw Error('Use one finish per edge.');
  const place = new Map(stations.map(({ vertexId }, i) => [vertexId, i]));
  if (
    finishes.every(({ from, to }) => {
      const i = place.get(from);
      return i !== undefined && stations[(i + 1) % stations.length]!.vertexId === to;
    })
  )
    return finishes;
  const pending = new Map(finishes.map((finish) => [finish.from, finish]));
  const at = vertices.map(({ vertexId }, i) => {
    const finish = pending.get(vertexId);
    if (finish && finish.to !== vertices[(i + 1) % vertices.length]!.vertexId)
      throw new Error('Remove the finish before changing its edge.');
    pending.delete(vertexId);
    return finish;
  });
  if (pending.size) throw new Error('The finish refers to a removed edge.');
  const continues = (i: number) => {
    const a = at.at(i - 1),
      b = at[i];
    return Boolean(
      a &&
        b &&
        a.kind === b.kind &&
        a.widthMm === b.widthMm &&
        a.foldIn3d === b.foldIn3d &&
        a.waistbandId === b.waistbandId,
    );
  };
  const origin = Math.max(
    0,
    at.findIndex((_, i) => !continues(i)),
  );
  const runs: { finish: ShirtEdgeFinish; points: ShirtPoint[] }[] = [];
  for (let k = 0; k < at.length; k++) {
    const i = (origin + k) % at.length;
    const finish = at[i];
    if (!finish) continue;
    if (!k || !continues(i)) runs.push({ finish, points: [vertices[i]!.pointMm] });
    runs.at(-1)!.points.push(vertices[(i + 1) % vertices.length]!.pointMm);
  }
  const taken = new Set<number>();
  return runs.flatMap(({ finish, points }) =>
    segmentsBeside(points, stations).flatMap((i) => {
      if (taken.has(i)) throw Error('Two finishes map to the same stitch segment. Check the edge.');
      taken.add(i);
      return [
        {
          ...finish,
          from: stations[i]!.vertexId,
          to: stations[(i + 1) % stations.length]!.vertexId,
        },
      ];
    }),
  );
}

/** Where a hem meets a side, the side mirrors at every fold so the turned cloth lies on the leg. */
function turnback(join: AllowanceJoin, finishes: ReadonlyMap<string, ShirtEdgeFinish>) {
  const { a, previous, current, hand, turn } = join;
  const hemOf = (id: string) => {
    const finish = finishes.get(id);
    return finish && edgeFinishCatalog[finish.kind].turns ? finish : undefined;
  };
  const before = hemOf(previous.id),
    after = hemOf(current.id);
  const finish = before ?? after;
  if (!finish || (before && after) || turn <= 1e-8) return;
  const [hem, side] = before ? [previous, current] : [current, previous];
  if (hem.width <= 0.001) return;
  const out = { x: hem.unit.y * hand, y: -hem.unit.x * hand };
  const rise = dot(side.unit, out);
  const lean = dot(side.unit, hem.unit) / rise;
  if (!Number.isFinite(lean) || Math.abs(lean) > 1.5) return;
  const start = minus(side.offset, a);
  const root = dot(start, hem.unit) - dot(start, out) * lean;
  const at = (depth: number) => {
    const under = depth > finish.widthMm ? 2 * finish.widthMm - depth : depth;
    const along = root - lean * under;
    return {
      x: a.x + hem.unit.x * along + out.x * depth,
      y: a.y + hem.unit.y * along + out.y * depth,
    };
  };
  const depths =
    hem.width > finish.widthMm + 1e-6 ? [0, finish.widthMm, hem.width] : [0, hem.width];
  const points = depths.map(at);
  return before ? points.reverse() : points;
}

function hemWidths(
  stations: Ring,
  profile: AllowanceProfile,
  finishes: readonly ShirtEdgeFinish[],
  activeFold: readonly number[],
) {
  const { indices, widths, own } = allowanceWidths(stations, profile, activeFold);
  const bySegment = new Map(finishes.map((finish) => [finish.from, finish]));
  return {
    indices,
    bySegment,
    // A hem brings its own cloth, so the piece's usual width does not add to it.
    widths: widths.map((width, i) => {
      const finish = bySegment.get(stations[i]!.vertexId);
      if (!finish || !finishDepth(finish)) return width;
      return own.has(i) && edgeFinishCatalog[finish.kind].turns < 2 ? width : 0;
    }),
  };
}

/** One cut outline from per-edge allowances and the hems turned on the same piece. */
export function projectHemmedAllowance(
  stations: Ring,
  profile: AllowanceProfile,
  finishes: readonly ShirtEdgeFinish[],
  fold?: Fold,
) {
  const { indices, widths, bySegment } = hemWidths(
    stations,
    profile,
    finishes,
    foldSegments(stations, fold),
  );
  const kinds = new Map(profile.corners.map(({ at, kind }) => [at, kind]));
  if (kinds.size !== profile.corners.length || [...kinds.keys()].some((at) => !indices.has(at)))
    throw new Error('An allowance refers to a corner that was removed.');
  const result = projectEdgeFinishes(stations, profile.defaultMm, finishes, undefined, {
    widths,
    join: (join) => {
      const kind = kinds.get(join.current.id);
      return (kind ? undefined : turnback(join, bySegment)) ?? allowanceJoinPoints(join, kind);
    },
  });
  return result;
}

// A new hem owns its depth. Preserve any remainder of a multi-segment override.
export function freeHemEdges(
  stations: Ring,
  profile: AllowanceProfile,
  finishes: readonly ShirtEdgeFinish[],
): AllowanceProfile {
  const remove = new Set(finishes.filter(finishDepth).map((f) => f.from));
  if (!remove.size) return profile;
  const { indices } = allowanceWidths(stations, profile, []);
  const edges = profile.edges.flatMap((edge) => {
    let i = indices.get(edge.from)!;
    const stop = indices.get(edge.to)!;
    const kept = [];
    let from: string | undefined;
    do {
      const key = stations[i]!.vertexId;
      if (remove.has(key)) {
        if (from) kept.push({ ...edge, from, to: key });
        from = undefined;
      } else from ??= key;
      i = (i + 1) % stations.length;
    } while (i !== stop);
    if (from) kept.push({ ...edge, from });
    return kept;
  });
  return { ...profile, edges };
}
