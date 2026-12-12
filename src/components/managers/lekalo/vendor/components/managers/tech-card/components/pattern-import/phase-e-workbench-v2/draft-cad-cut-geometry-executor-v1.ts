import type { PieceSizeSpec, PieceSpec, PtMm, WriteJob } from 'lib/pattern-import/types';

import type { PatternImportDxfPhaseEDraftCadCommandV1 } from 'components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/draft-cad-session-v1';

export const PATTERN_IMPORT_DXF_PHASE_E_DRAFT_CAD_CUT_GEOMETRY_EXECUTOR_V1 =
  'pattern-import-dxf-phase-e-draft-cad-cut-geometry-executor/1' as const;

type CutCommand = Extract<PatternImportDxfPhaseEDraftCadCommandV1, { tool: 'cut' }>;

export type PatternImportDxfPhaseEDraftCadCutGeometryBlockerCodeV1 =
  | 'invalid-input'
  | 'piece-unavailable'
  | 'unsupported-piece-geometry'
  | 'self-intersecting-boundary'
  | 'cut-intersection-ambiguous'
  | 'cut-tangent-or-degenerate'
  | 'feature-partition-ambiguous';

export type PatternImportDxfPhaseEDraftCadCutGeometryResultV1 =
  | Readonly<{
      ok: true;
      job: WriteJob;
      sourcePieceIdentity: string;
      derivedPieceIdentities: readonly [string, string];
      blockers: readonly [];
    }>
  | Readonly<{
      ok: false;
      job: null;
      sourcePieceIdentity: string | null;
      derivedPieceIdentities: null;
      blockers: readonly [
        Readonly<{
          code: PatternImportDxfPhaseEDraftCadCutGeometryBlockerCodeV1;
          detail: string;
        }>,
      ];
    }>;

export const PATTERN_IMPORT_DXF_PHASE_E_DRAFT_CAD_CUT_GEOMETRY_CLAIMS_V1 = Object.freeze({
  sessionLocal: true,
  retainedPieceSpecWriterReused: true,
  sourceJobMutated: false,
  exactlyTwoDerivedPieces: true,
  allSizesMustSplitExactly: true,
  stableDerivedIdentity: true,
  ambiguousFeaturePartitionFailsClosed: true,
  persistenceIntegrated: false,
} as const);

const EPS = 1e-7;

function deepFreeze<T>(value: T, seen = new Set<object>()): T {
  if (!value || typeof value !== 'object' || seen.has(value) || Object.isFrozen(value))
    return value;
  seen.add(value);
  for (const child of Object.values(value as Record<string, unknown>)) deepFreeze(child, seen);
  return Object.freeze(value);
}

function blocked(
  code: PatternImportDxfPhaseEDraftCadCutGeometryBlockerCodeV1,
  detail: string,
  sourcePieceIdentity: string | null = null,
): PatternImportDxfPhaseEDraftCadCutGeometryResultV1 {
  return deepFreeze({
    ok: false as const,
    job: null,
    sourcePieceIdentity,
    derivedPieceIdentities: null,
    blockers: [{ code, detail }] as const,
  });
}

function finitePoint(point: PtMm): boolean {
  return Number.isFinite(point.x) && Number.isFinite(point.y);
}

function samePoint(left: PtMm, right: PtMm): boolean {
  return Math.abs(left.x - right.x) <= EPS && Math.abs(left.y - right.y) <= EPS;
}

function cross(a: PtMm, b: PtMm): number {
  return a.x * b.y - a.y * b.x;
}

function subtract(a: PtMm, b: PtMm): PtMm {
  return { x: a.x - b.x, y: a.y - b.y };
}

function areaSigned(points: readonly PtMm[]): number {
  return (
    points.reduce((sum, point, index) => {
      const next = points[(index + 1) % points.length]!;
      return sum + point.x * next.y - next.x * point.y;
    }, 0) / 2
  );
}

function pointOnSegment(point: PtMm, from: PtMm, to: PtMm): boolean {
  const line = cross(subtract(point, from), subtract(to, from));
  if (Math.abs(line) > EPS) return false;
  return (
    point.x >= Math.min(from.x, to.x) - EPS &&
    point.x <= Math.max(from.x, to.x) + EPS &&
    point.y >= Math.min(from.y, to.y) - EPS &&
    point.y <= Math.max(from.y, to.y) + EPS
  );
}

function pointLocation(point: PtMm, polygon: readonly PtMm[]): -1 | 0 | 1 {
  for (let index = 0; index < polygon.length; index += 1) {
    if (pointOnSegment(point, polygon[index]!, polygon[(index + 1) % polygon.length]!)) return 0;
  }
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index++) {
    const currentPoint = polygon[index]!;
    const previousPoint = polygon[previous]!;
    if (
      currentPoint.y > point.y !== previousPoint.y > point.y &&
      point.x <
        ((previousPoint.x - currentPoint.x) * (point.y - currentPoint.y)) /
          (previousPoint.y - currentPoint.y) +
          currentPoint.x
    )
      inside = !inside;
  }
  return inside ? 1 : -1;
}

function segmentsIntersect(a: PtMm, b: PtMm, c: PtMm, d: PtMm): boolean {
  const ab = subtract(b, a);
  const cd = subtract(d, c);
  const denominator = cross(ab, cd);
  const ca = subtract(c, a);
  if (Math.abs(denominator) <= EPS)
    return (
      pointOnSegment(a, c, d) ||
      pointOnSegment(b, c, d) ||
      pointOnSegment(c, a, b) ||
      pointOnSegment(d, a, b)
    );
  const t = cross(ca, cd) / denominator;
  const u = cross(ca, ab) / denominator;
  return t >= -EPS && t <= 1 + EPS && u >= -EPS && u <= 1 + EPS;
}

function selfIntersects(polygon: readonly PtMm[]): boolean {
  for (let left = 0; left < polygon.length; left += 1) {
    const leftNext = (left + 1) % polygon.length;
    for (let right = left + 1; right < polygon.length; right += 1) {
      const rightNext = (right + 1) % polygon.length;
      if (left === right || leftNext === right || rightNext === left) continue;
      if (left === 0 && rightNext === 0) continue;
      if (
        segmentsIntersect(polygon[left]!, polygon[leftNext]!, polygon[right]!, polygon[rightNext]!)
      )
        return true;
    }
  }
  return false;
}

type BoundaryIntersection = Readonly<{ point: PtMm; edgeIndex: number; cutProgress: number }>;

function boundaryIntersections(
  polygon: readonly PtMm[],
  from: PtMm,
  to: PtMm,
): readonly BoundaryIntersection[] | null {
  const cut = subtract(to, from);
  const intersections: BoundaryIntersection[] = [];
  for (let edgeIndex = 0; edgeIndex < polygon.length; edgeIndex += 1) {
    const edgeFrom = polygon[edgeIndex]!;
    const edgeTo = polygon[(edgeIndex + 1) % polygon.length]!;
    const edge = subtract(edgeTo, edgeFrom);
    const denominator = cross(cut, edge);
    const offset = subtract(edgeFrom, from);
    if (Math.abs(denominator) <= EPS) {
      if (Math.abs(cross(offset, cut)) <= EPS) return null;
      continue;
    }
    const cutProgress = cross(offset, edge) / denominator;
    const edgeProgress = cross(offset, cut) / denominator;
    if (
      cutProgress < -EPS ||
      cutProgress > 1 + EPS ||
      edgeProgress <= EPS ||
      edgeProgress >= 1 - EPS
    )
      continue;
    intersections.push({
      point: {
        x: from.x + cut.x * Math.max(0, Math.min(1, cutProgress)),
        y: from.y + cut.y * Math.max(0, Math.min(1, cutProgress)),
      },
      edgeIndex,
      cutProgress: Math.max(0, Math.min(1, cutProgress)),
    });
  }
  return intersections;
}

function openPolygon(points: readonly PtMm[]): readonly PtMm[] {
  if (points.length > 1 && samePoint(points[0]!, points.at(-1)!)) return points.slice(0, -1);
  return points;
}

function splitPolygon(
  sourcePoints: readonly PtMm[],
  from: PtMm,
  to: PtMm,
):
  | Readonly<{ ok: true; polygons: readonly [readonly PtMm[], readonly PtMm[]] }>
  | Readonly<{
      ok: false;
      code:
        | 'unsupported-piece-geometry'
        | 'self-intersecting-boundary'
        | 'cut-intersection-ambiguous'
        | 'cut-tangent-or-degenerate';
      detail: string;
    }> {
  const polygon = openPolygon(sourcePoints).map(({ x, y }) => ({ x, y }));
  if (polygon.length < 3 || polygon.some((point) => !finitePoint(point)))
    return {
      ok: false,
      code: 'unsupported-piece-geometry',
      detail: 'Cut requires one finite closed PieceSpec boundary with at least three vertices.',
    };
  if (polygon.some((point, index) => samePoint(point, polygon[(index + 1) % polygon.length]!)))
    return {
      ok: false,
      code: 'unsupported-piece-geometry',
      detail: 'Cut refuses a source boundary with a zero-length edge.',
    };
  if (Math.abs(areaSigned(polygon)) <= EPS)
    return {
      ok: false,
      code: 'cut-tangent-or-degenerate',
      detail: 'The source boundary has zero usable area.',
    };
  if (selfIntersects(polygon))
    return {
      ok: false,
      code: 'self-intersecting-boundary',
      detail: 'Cut refuses a self-intersecting source boundary.',
    };
  if (!finitePoint(from) || !finitePoint(to) || samePoint(from, to))
    return {
      ok: false,
      code: 'cut-tangent-or-degenerate',
      detail: 'Cut requires two distinct finite points.',
    };
  const intersections = boundaryIntersections(polygon, from, to);
  if (!intersections)
    return {
      ok: false,
      code: 'cut-intersection-ambiguous',
      detail: 'Cut overlaps a boundary edge and cannot choose one exact split.',
    };
  if (intersections.length !== 2)
    return {
      ok: false,
      code: intersections.length < 2 ? 'cut-tangent-or-degenerate' : 'cut-intersection-ambiguous',
      detail: `Cut must cross exactly two boundary edges; observed ${intersections.length}.`,
    };
  const [first, second] = [...intersections].sort(
    (left, right) => left.edgeIndex - right.edgeIndex,
  );
  if (!first || !second || first.edgeIndex === second.edgeIndex)
    return {
      ok: false,
      code: 'cut-tangent-or-degenerate',
      detail: 'Cut intersections do not divide the boundary into two paths.',
    };
  const firstPath: PtMm[] = [{ ...first.point }];
  for (let index = first.edgeIndex + 1; index <= second.edgeIndex; index += 1)
    firstPath.push({ ...polygon[index]! });
  firstPath.push({ ...second.point });
  const secondPath: PtMm[] = [{ ...second.point }];
  for (let index = second.edgeIndex + 1; index < polygon.length; index += 1)
    secondPath.push({ ...polygon[index]! });
  for (let index = 0; index <= first.edgeIndex; index += 1) secondPath.push({ ...polygon[index]! });
  secondPath.push({ ...first.point });
  if (
    firstPath.length < 3 ||
    secondPath.length < 3 ||
    Math.abs(areaSigned(firstPath)) <= EPS ||
    Math.abs(areaSigned(secondPath)) <= EPS ||
    selfIntersects(firstPath) ||
    selfIntersects(secondPath)
  )
    return {
      ok: false,
      code: 'cut-tangent-or-degenerate',
      detail: 'Cut produced a degenerate or self-intersecting derived boundary.',
    };
  return { ok: true, polygons: [firstPath, secondPath] };
}

/** Split one ring along a snapped path, retaining identical sewing stations on both sides. */
export function splitDraftCutPathV1(source: readonly PtMm[], path: readonly PtMm[]): {
  ok: true;
  polygons: readonly [readonly PtMm[], readonly PtMm[]];
} | {
  ok: false;
  code: 'cut-tangent-or-degenerate';
  detail: string;
} {
  const ring = [...openPolygon(source)];
  const rejected = (detail: string) => ({ ok: false as const, code: 'cut-tangent-or-degenerate' as const, detail });
  if (path.length < 2 || path.some((point) => !finitePoint(point)))
    return rejected('Choose two different edges of the same piece.');
  const first = path[0]!, last = path.at(-1)!;
  if (samePoint(first, last)) return rejected('Cut needs two distinct endpoints.');
  for (const point of [first, last]) {
    if (ring.some((vertex) => samePoint(vertex, point))) continue;
    const edge = ring.findIndex((a, i) => pointOnSegment(point, a, ring[(i + 1) % ring.length]!));
    if (edge < 0) return rejected('Both ends must be on the cut edge.');
    ring.splice(edge + 1, 0, point);
  }
  const bends = path.slice(1, -1);
  if (bends.some((point) => pointLocation(point, ring) !== 1))
    return rejected('Keep the cut between its endpoints inside the fabric.');
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    if (samePoint(a, b) || pointLocation({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, ring) !== 1)
      return rejected('Keep the cut between its endpoints inside the fabric.');
    if (ring.some((c, j) => {
      const d = ring[(j + 1) % ring.length]!;
      if ([a, b].some((point) => samePoint(point, c) || samePoint(point, d))) return false;
      return segmentsIntersect(a, b, c, d);
    })) return rejected('The cut crosses an edge before reaching its endpoint.');
  }
  const a = ring.findIndex((point) => samePoint(point, first));
  const b = ring.findIndex((point) => samePoint(point, last));
  const between = (from: number, to: number) =>
    from < to ? ring.slice(from, to + 1) : [...ring.slice(from), ...ring.slice(0, to + 1)];
  const left = [...between(a, b), ...[...bends].reverse()];
  const right = [...between(b, a), ...bends];
  if ([left, right].some((polygon) => polygon.length < 3 || Math.abs(areaSigned(polygon)) < 1 || selfIntersects(polygon)))
    return rejected('The cut crosses itself or leaves a panel with no usable area.');
  return { ok: true, polygons: [left, right] };
}

function pointsExactlyEqual(left: readonly PtMm[], right: readonly PtMm[]): boolean {
  const openLeft = openPolygon(left);
  const openRight = openPolygon(right);
  return (
    openLeft.length === openRight.length &&
    openLeft.every((point, index) => samePoint(point, openRight[index]!))
  );
}

function featureSide(
  points: readonly PtMm[],
  polygons: readonly [readonly PtMm[], readonly PtMm[]],
) {
  const sides = new Set<number>();
  for (const point of points) {
    const memberships = polygons
      .map((polygon, index) => (pointLocation(point, polygon) >= 0 ? index : -1))
      .filter((index) => index >= 0);
    if (memberships.length !== 1) return null;
    sides.add(memberships[0]!);
  }
  return sides.size === 1 ? [...sides][0]! : null;
}

function splitInternalLine(points: readonly PtMm[], cut: readonly PtMm[],
  sides: readonly [readonly PtMm[], readonly PtMm[]]) {
  const segments: { side: number; points: PtMm[] }[] = [];
  const boundaries = [cut, ...sides.map((ring) => [...ring, ring[0]!])];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!;
    const line = subtract(b, a);
    const ticks = [0, 1];
    boundaries.forEach((boundary) => boundary.slice(1).forEach((d, j) => {
      const c = boundary[j]!;
      const edge = subtract(d, c);
      const denominator = cross(line, edge);
      if (Math.abs(denominator) < EPS) return;
      const offset = subtract(c, a);
      const t = cross(offset, edge) / denominator;
      const u = cross(offset, line) / denominator;
      if (t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS) ticks.push(t);
    }));
    ticks.sort((a, b) => a - b);
    const at = (t: number) => ({ x: a.x + line.x * t, y: a.y + line.y * t });
    for (let j = 1; j < ticks.length; j++) {
      const start = ticks[j - 1]!, end = ticks[j]!;
      if (end - start < EPS || samePoint(a, b)) continue;
      const middle = at((start + end) / 2);
      const owners = sides.flatMap((polygon, side) => pointLocation(middle, polygon) === 1 ? [side] : []);
      if (owners.length !== 1) continue;
      const side = owners[0]!;
      const previous = segments.at(-1);
      const from = at(start), to = at(end);
      if (previous?.side === side && samePoint(from, previous.points.at(-1)!)) previous.points.push(to);
      else segments.push({ side, points: [from, to] });
    }
  }
  return segments;
}

function containsHole(polygon: readonly PtMm[], hole: readonly PtMm[]): boolean {
  return hole.every((from, index) => {
    const to = hole[(index + 1) % hole.length]!;
    return (
      pointLocation(from, polygon) === 1 &&
      !polygon.some((a, edge) =>
        segmentsIntersect(from, to, a, polygon[(edge + 1) % polygon.length]!),
      )
    );
  });
}

function bbox(points: readonly PtMm[]) {
  return {
    minX: Math.min(...points.map(({ x }) => x)),
    minY: Math.min(...points.map(({ y }) => y)),
    maxX: Math.max(...points.map(({ x }) => x)),
    maxY: Math.max(...points.map(({ y }) => y)),
  };
}

export function partitionDraftCutSizeV1(
  size: PieceSizeSpec,
  from: PtMm,
  to: PtMm,
  path?: readonly PtMm[],
):
  | Readonly<{ ok: true; sizes: readonly [PieceSizeSpec, PieceSizeSpec] }>
  | Readonly<{
      ok: false;
      code: PatternImportDxfPhaseEDraftCadCutGeometryBlockerCodeV1;
      detail: string;
    }> {
  if (size.continuity || size.repair || size.kinks?.length)
    return {
      ok: false,
      code: 'unsupported-piece-geometry',
      detail: `Size ${size.sizeToken} carries repair evidence that Cut cannot repartition losslessly.`,
    };
  if (size.seam && !pointsExactlyEqual(size.seam, size.cut))
    return {
      ok: false,
      code: 'unsupported-piece-geometry',
      detail: `Size ${size.sizeToken} has an independent seam contour that Cut cannot repartition losslessly.`,
    };
  const split = path ? splitDraftCutPathV1(size.cut, path) : splitPolygon(size.cut, from, to);
  if (!split.ok) return split;
  const [left, right] = split.polygons;
  const { cutLoops, pointMarks, textMarks, ...base } = size;
  const output = [
    {
      ...structuredClone(base),
      cut: left.map((point) => ({ ...point })),
      seam: size.seam ? left.map((point) => ({ ...point })) : null,
      notches: [],
      drills: [],
      internal: [],
      ...(textMarks?.length ? { textMarks: [] } : {}),
      ...(pointMarks?.length ? { pointMarks: [] } : {}),
      grain: null,
      fold: null,
      offset: null,
      walls: [],
      bbox: bbox(left),
      areaMm2: Math.abs(areaSigned(left)),
    },
    {
      ...structuredClone(base),
      cut: right.map((point) => ({ ...point })),
      seam: size.seam ? right.map((point) => ({ ...point })) : null,
      notches: [],
      drills: [],
      internal: [],
      ...(textMarks?.length ? { textMarks: [] } : {}),
      ...(pointMarks?.length ? { pointMarks: [] } : {}),
      grain: null,
      fold: null,
      offset: null,
      walls: [],
      bbox: bbox(right),
      areaMm2: Math.abs(areaSigned(right)),
    },
  ] as [PieceSizeSpec, PieceSizeSpec];
  for (const loop of cutLoops ?? []) {
    const hole = openPolygon(loop);
    const area = areaSigned(hole);
    if (
      hole.length < 3 ||
      hole.some((point) => !finitePoint(point)) ||
      !(area < -EPS) ||
      selfIntersects(hole)
    )
      return {
        ok: false,
        code: 'unsupported-piece-geometry',
        detail: `Size ${size.sizeToken} has a secondary cut loop without a simple clockwise hole boundary.`,
      };
    const [owner, secondOwner] = output.filter((derived) => containsHole(derived.cut, hole));
    if (!owner || secondOwner)
      return {
        ok: false,
        code: 'feature-partition-ambiguous',
        detail: `A hole in size ${size.sizeToken} crosses or touches a resulting cut boundary.`,
      };
    (owner.cutLoops ??= []).push(structuredClone(loop));
    owner.areaMm2 += area;
  }
  const notchOwners = new Map<string, number>();
  for (const notch of size.notches) {
    const side = featureSide([notch.at, ...notch.seg], split.polygons);
    if (side === null)
      return {
        ok: false,
        code: 'feature-partition-ambiguous',
        detail: `A notch in size ${size.sizeToken} lies on the cut chord.`,
      };
    const id = notch.authoredGroup?.groupId;
    if (id) {
      const owner = notchOwners.get(id);
      if (owner !== undefined && owner !== side)
        return {
          ok: false,
          code: 'feature-partition-ambiguous',
          detail: `An authored notch group in size ${size.sizeToken} crosses the cut chord.`,
        };
      notchOwners.set(id, side);
    }
    output[side].notches.push(structuredClone(notch));
  }
  for (const drill of size.drills) {
    const side = featureSide([drill.at], split.polygons);
    if (side === null)
      return {
        ok: false,
        code: 'feature-partition-ambiguous',
        detail: `A drill in size ${size.sizeToken} lies on the cut chord.`,
      };
    output[side].drills.push(structuredClone(drill));
  }
  for (const mark of textMarks ?? []) {
    const side = featureSide([mark.at], split.polygons);
    if (side === null)
      return {
        ok: false,
        code: 'feature-partition-ambiguous',
        detail: `A text anchor in size ${size.sizeToken} lies on the cut chord.`,
      };
    output[side].textMarks!.push(structuredClone(mark));
  }
  for (const mark of pointMarks ?? []) {
    const side = featureSide([mark.at], split.polygons);
    if (side === null)
      return {
        ok: false,
        code: 'feature-partition-ambiguous',
        detail: `A construction point in size ${size.sizeToken} lies on the cut chord.`,
      };
    output[side].pointMarks!.push(structuredClone(mark));
  }
  for (const internal of size.internal) {
    const side = featureSide(internal.pts, split.polygons);
    if (side !== null && !path) {
      output[side].internal.push(structuredClone(internal));
      continue;
    }
    const canSplit = !internal.authoredTurnAllowance && !['draft-cad:dart', 'draft-cad:fish-eye'].includes(internal.label ?? '');
    const line = internal.closed ? [...internal.pts, internal.pts[0]!] : internal.pts;
    const parts = path && canSplit
      ? splitInternalLine(line, path, split.polygons) : undefined;
    if (parts?.length) {
      if (parts.length === 1 && side !== null && parts[0]!.points.length === internal.pts.length) {
        output[side].internal.push(structuredClone(internal));
      } else {
        for (const { side, points } of parts) {
          output[side].internal.push({ ...internal, pts: points, closed: false, authoredQuadratic: undefined,
            label: internal.label?.startsWith('draft-cad:') ? 'draft-cad:internal-line' : internal.label });
        }
      }
    } else if (side !== null) output[side].internal.push(structuredClone(internal));
    else return {
      ok: false,
      code: 'feature-partition-ambiguous',
      detail: `An internal feature in size ${size.sizeToken} crosses the cut.`,
    };
  }
  if (size.grain) {
    const side = featureSide([size.grain.a, size.grain.b], split.polygons);
    if (side === null)
      return {
        ok: false,
        code: 'feature-partition-ambiguous',
        detail: `The grainline in size ${size.sizeToken} crosses the cut chord.`,
      };
    output[side].grain = structuredClone(size.grain);
  }
  if (size.fold) {
    const side = featureSide([size.fold.a, size.fold.b], split.polygons);
    if (side === null)
      return {
        ok: false,
        code: 'feature-partition-ambiguous',
        detail: `The fold line in size ${size.sizeToken} crosses the cut chord.`,
      };
    output[side].fold = structuredClone(size.fold);
  }
  return { ok: true, sizes: output };
}

function fnv1a64(value: string): string {
  let hash = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(value)) {
    hash ^= BigInt(byte);
    hash = BigInt.asUintN(64, hash * 0x100000001b3n);
  }
  return hash.toString(16).padStart(16, '0');
}

function normalizedCutKey(points: readonly PtMm[]): string {
  const normalized = points.map(({ x, y }) => [x, y] as const);
  const reversed = [...normalized].reverse();
  return JSON.stringify(
    JSON.stringify(normalized) <= JSON.stringify(reversed) ? normalized : reversed,
  );
}

function derivedPiece(source: PieceSpec, identity: string, suffix: 'A' | 'B'): PieceSpec {
  return {
    ...structuredClone(source),
    identity,
    code: `${source.code}_CUT`,
    mods: [...source.mods, suffix],
    displayName: `${source.displayName} · cut ${suffix}`,
    nameOrigin: 'operator',
    pairHand: null,
    pairOf: null,
    piecesPerGarment: source.piecesPerGarment,
    sizes: [],
  };
}

/**
 * Applies one explicit two-point Cut to every retained size of one PieceSpec. The source writer job
 * is detached first and remains untouched; any size or feature that cannot be partitioned exactly
 * blocks the entire split.
 */
export function executePatternImportDxfPhaseEDraftCadCutGeometryV1(
  sourceJob: WriteJob,
  command: CutCommand,
): PatternImportDxfPhaseEDraftCadCutGeometryResultV1 {
  let job: WriteJob;
  try {
    job = structuredClone(sourceJob);
  } catch {
    return blocked('invalid-input', 'Cut source writer job could not be detached safely.');
  }
  if (
    !command ||
    command.tool !== 'cut' ||
    command.payload.keepSide !== 'both' ||
    command.payload.pointsMm.length !== 2 ||
    !command.target.pieceId ||
    !command.target.pieceLineKey
  )
    return blocked(
      'invalid-input',
      'Cut requires one exact target, two points and keepSide=both.',
      command?.target?.pieceId ?? null,
    );
  const sourceMatches = job.pieces.filter(({ identity }) => identity === command.target.pieceId);
  if (sourceMatches.length !== 1)
    return blocked(
      'piece-unavailable',
      `Cut target ${command.target.pieceId} must resolve to one retained PieceSpec.`,
      command.target.pieceId,
    );
  const source = sourceMatches[0]!;
  if (!source.sizes.length)
    return blocked(
      'unsupported-piece-geometry',
      `Cut target ${source.identity} has no retained sizes to split.`,
      source.identity,
    );
  const [from, to] = command.payload.pointsMm;
  const fingerprint = fnv1a64(
    `${source.identity}\u0000${command.target.pieceLineKey}\u0000${normalizedCutKey([from!, to!])}`,
  );
  // The exact DXF curve ID encodes the whole block name. Keep the derived name bounded, with
  // the original identity and line fully represented in the fingerprint and the visible label.
  const stem = `C${fingerprint.slice(0, 10).toUpperCase()}`;
  const identities = [`${stem}A`, `${stem}B`] as const;
  if (
    job.pieces.some(({ identity }) => identities.includes(identity as (typeof identities)[number]))
  )
    return blocked(
      'piece-unavailable',
      'Derived Cut identities collide with retained PieceSpec identities.',
      source.identity,
    );
  const derived = [
    derivedPiece(source, identities[0], 'A'),
    derivedPiece(source, identities[1], 'B'),
  ];
  for (const size of source.sizes) {
    const result = partitionDraftCutSizeV1(size, from!, to!);
    if (!result.ok) return blocked(result.code, result.detail, source.identity);
    derived[0]!.sizes.push(result.sizes[0]);
    derived[1]!.sizes.push(result.sizes[1]);
  }
  const sourceIndex = job.pieces.findIndex(({ identity }) => identity === source.identity);
  job.pieces.splice(sourceIndex, 1, derived[0]!, derived[1]!);
  return deepFreeze({
    ok: true as const,
    job,
    sourcePieceIdentity: source.identity,
    derivedPieceIdentities: identities,
    blockers: [] as const,
  });
}
