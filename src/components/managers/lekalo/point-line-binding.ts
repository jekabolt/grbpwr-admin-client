import { z } from 'zod';
import { dist, pathOf, pointAt, signedArea } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { seamCornerIndices } from './seam-span';

const id = z.string().min(1).max(256);
const referenceRole = z.enum(['cut-boundary', 'sewing-boundary']);

export const pointLineReferenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('boundary'), role: referenceRole, from: id, to: id }),
  z.object({ kind: z.literal('mark'), markId: id }),
  z.object({
    kind: z.literal('internal'),
    source: id,
    size: id,
    path: z.string().min(1).max(8192),
  }),
]);

export const pointLineBindingSchema = z
  .object({
    index: z.number().int().min(0).max(255),
    reference: pointLineReferenceSchema,
    station: z.discriminatedUnion('unit', [
      z.object({ unit: z.literal('ratio'), value: z.number().min(0).max(1) }),
      z.object({ unit: z.literal('mm'), value: z.number().min(0).max(10000) }),
    ]),
    offsetMm: z.number().min(-1000).max(1000),
    translate: z.literal(true).optional(),
    direction: z.enum(['parallel', 'perpendicular', 'tangent']).optional(),
    reverseDirection: z.literal(true).optional(),
    level: z
      .object({
        reference: pointLineReferenceSchema,
        dropMm: z.number().min(-10000).max(10000),
        end: z.literal(true).optional(),
      })
      .strict()
      .optional(),
    fromEnd: z.literal(true).optional(),
  })
  .strict()
  .refine(
    (b) => !b.level || referenceKey(b.reference) !== referenceKey(b.level.reference),
    'Unsupported point constraint. Pick two different guides.',
  )
  .refine(
    (b) =>
      b.direction
        ? b.translate && !b.level && b.index <= 1 && (b.direction !== 'tangent' || b.offsetMm === 0)
        : !b.reverseDirection,
    'Unsupported point constraint. Use a single guide for the direction of a straight line.',
  );

export const pointLineBindingsSchema = z
  .array(pointLineBindingSchema)
  .max(256)
  .superRefine((links, ctx) => {
    if (new Set(links.map(({ index }) => index)).size !== links.length)
      ctx.addIssue({ code: 'custom', message: 'A control point can have one line reference.' });
    if (links.length > 1 && links.some(({ translate }) => translate))
      ctx.addIssue({ code: 'custom', message: 'A translated shape can have one line reference.' });
  });

export type PointLineReference = z.infer<typeof pointLineReferenceSchema>;
export type PointLineBinding = z.infer<typeof pointLineBindingSchema>;
export type ResolvedBinding = Readonly<{
  tangent: ShirtPoint;
  level?: { source: readonly ShirtPoint[]; at: ShirtPoint };
  source: readonly ShirtPoint[];
  base: ShirtPoint;
  target: ShirtPoint;
  lengthMm: number;
  stationMm: number;
}>;

export function bindingReferences({ reference, level }: PointLineBinding) {
  return level ? [reference, level.reference] : [reference];
}

export type BoundaryReference = Extract<PointLineReference, { kind: 'boundary' }>;
export type ReferencePath = Readonly<{ points: readonly ShirtPoint[]; insideSign?: number }>;

export function referenceKey(reference: PointLineReference) {
  if (reference.kind === 'internal')
    return JSON.stringify([reference.source, reference.size, reference.path]);
  return reference.kind === 'mark'
    ? 'line:' + reference.markId
    : JSON.stringify([reference.role, reference.from, reference.to]);
}

function contoursFor(fixture: ShirtFixture, pieceId: string) {
  return fixture.tableProjection.pieces.find((piece) => piece.pieceId === pieceId)?.contours ?? [];
}

export function boundaryReferencePath(
  fixture: ShirtFixture,
  pieceId: string,
  reference: BoundaryReference,
): ReferencePath | undefined {
  const ring = contoursFor(fixture, pieceId).find(({ role }) => role === reference.role)?.vertices;
  if (!ring?.length) return;
  const from = ring.findIndex(({ vertexId }) => vertexId === reference.from);
  const to = ring.findIndex(({ vertexId }) => vertexId === reference.to);
  if (from < 0 || to < 0 || from === to) return;
  const count = (to - from + ring.length) % ring.length;
  const points = Array.from(
    { length: count + 1 },
    (_, step) => ring[(from + step) % ring.length]!.pointMm,
  );
  return { points, insideSign: signedArea(ring.map(({ pointMm }) => pointMm)) < 0 ? -1 : 1 };
}

export function boundaryReferenceOptions(fixture: ShirtFixture, pieceId: string) {
  return contoursFor(fixture, pieceId).flatMap(({ role, closed, vertices }) => {
    if (!closed || (role !== 'cut-boundary' && role !== 'sewing-boundary') || vertices.length < 3)
      return [];
    const points = vertices.map(({ pointMm }) => pointMm);
    const corners = seamCornerIndices(points);
    const stops = corners.length >= 2 ? corners : vertices.map((_, index) => index);
    return stops.map((start, order) => {
      const end = stops[(order + 1) % stops.length]!;
      const reference: BoundaryReference = {
        kind: 'boundary',
        role,
        from: vertices[start]!.vertexId,
        to: vertices[end]!.vertexId,
      };
      const count = (end - start + points.length) % points.length;
      const path = Array.from(
        { length: count + 1 },
        (_, step) => points[(start + step) % points.length]!,
      );
      const startPoint = path[0]!;
      const endPoint = path.at(-1)!;
      const axis =
        Math.abs(endPoint.x - startPoint.x) >= Math.abs(endPoint.y - startPoint.y)
          ? 'Horizontal'
          : 'Vertical';
      return { reference, order: order + 1, axis, lengthMm: pathOf(path, false)?.total ?? 0 };
    });
  });
}

export function resolvePointLineBinding(
  reference: ReferencePath | undefined,
  rule: Pick<PointLineBinding, 'station' | 'offsetMm' | 'fromEnd' | 'level'>,
  height?: ReferencePath,
): ResolvedBinding | undefined {
  if (!reference) return;
  if (rule.level) {
    const at = rule.level.end ? height?.points.at(-1) : height?.points[0];
    if (!height || !at || !pathOf(height.points, false)) return;
    const row = resolveAtHeight(reference, at.y - rule.level.dropMm, rule.offsetMm);
    return row && { ...row, level: { source: height.points, at } };
  }
  const path = pathOf(reference.points, false);
  if (!path) return;
  const along =
    rule.station.unit === 'ratio' ? path.total * rule.station.value : rule.station.value;
  if (
    !Number.isFinite(along) ||
    !Number.isFinite(rule.offsetMm) ||
    along < 0 ||
    along > path.total + 1e-6
  )
    return;
  const stationMm = rule.fromEnd ? Math.max(0, path.total - along) : Math.min(path.total, along);
  const base = pointAt(path, stationMm);
  const a = pointAt(path, stationMm - 0.02);
  const b = pointAt(path, stationMm + 0.02);
  const width = dist(a, b);
  if (!Number.isFinite(width) || width <= 1e-8) return;
  const tangent = { x: (b.x - a.x) / width, y: (b.y - a.y) / width };
  return {
    tangent,
    source: reference.points,
    base,
    lengthMm: path.total,
    stationMm,
    target: {
      x: base.x - tangent.y * rule.offsetMm,
      y: base.y + tangent.x * rule.offsetMm,
    },
  };
}

export function resolveAtHeight(
  reference: ReferencePath,
  y: number,
  offsetMm: number,
): ResolvedBinding | undefined {
  const hit = horizontalStation(reference.points, y);
  if (hit === undefined || !Number.isFinite(offsetMm)) return;
  const row = resolvePointLineBinding(reference, {
    station: { unit: 'mm', value: hit },
    offsetMm: 0,
  });
  return row && { ...row, target: { x: row.base.x + offsetMm, y } };
}

// A horizontal overlap or two crossings would let an edit jump to another
// branch. Count the shared vertex of consecutive spans only once.
function horizontalStation(points: readonly ShirtPoint[], y: number) {
  let length = 0,
    hit: number | undefined;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!,
      b = points[i]!,
      span = dist(a, b);
    if (Math.abs(b.y - a.y) < 1e-8) {
      if (span > 1e-7 && Math.abs(y - a.y) < 1e-7) return;
    } else {
      const t = (y - a.y) / (b.y - a.y);
      if (t >= 0 && t <= 1) {
        const station = length + t * span;
        if (hit !== undefined && Math.abs(hit - station) > 1e-6) return;
        hit = station;
      }
    }
    length += span;
  }
  return hit;
}

export function applyPointLineBindings(
  points: readonly ShirtPoint[],
  bindings: readonly PointLineBinding[],
  getReference: (reference: PointLineReference) => ReferencePath | undefined,
) {
  const results = bindings.map((binding) => ({
    binding,
    geometry:
      points[binding.index] &&
      (!binding.direction || points.length === 2
        ? resolvePointLineBinding(
            getReference(binding.reference),
            binding,
            binding.level && getReference(binding.level.reference),
          )
        : undefined),
  }));
  const translation = results.find(({ binding, geometry }) => binding.translate && geometry);
  if (translation?.geometry) {
    const source = points[translation.binding.index]!;
    const target = translation.geometry.target;
    const { direction, index, reverseDirection } = translation.binding;
    if (direction) {
      // The reference is oriented from its first point to its last. Measuring
      // from the far end changes the station, never the line's direction.
      const { x, y } = translation.geometry.tangent;
      const length = dist(source, points[1 - index]!) * (reverseDirection ? -1 : 1);
      const other =
        direction === 'perpendicular'
          ? { x: target.x - length * y, y: target.y + length * x }
          : { x: target.x + length * x, y: target.y + length * y };
      return { points: index === 0 ? [target, other] : [other, target], results };
    }
    return {
      points: points.map(({ x, y }) => ({
        x: x + target.x - source.x,
        y: y + target.y - source.y,
      })),
      results,
    };
  }
  const posed = [...points];
  for (const { binding, geometry } of results) if (geometry) posed[binding.index] = geometry.target;
  return { points: posed, results };
}
