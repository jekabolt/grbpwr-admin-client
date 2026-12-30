import { z } from 'zod';
import { dist, pathOf, pointAt, signedArea } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { seamCornerIndices } from './seam-span';

const id = z.string().min(1).max(256);
const referenceRole = z.enum(['cut-boundary', 'sewing-boundary']);

export const pointLineReferenceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('boundary'), role: referenceRole, from: id, to: id }),
  z.object({ kind: z.literal('mark'), markId: id }),
]);

export const pointLineBindingSchema = z.object({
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
    .optional(),
  fromEnd: z.literal(true).optional(),
});

export const pointLineBindingsSchema = z
  .array(pointLineBindingSchema)
  .max(256)
  .superRefine((links, ctx) => {
    if (new Set(links.map(({ index }) => index)).size !== links.length)
      ctx.addIssue({ code: 'custom', message: 'A control point can have one line reference.' });
    if (
      links.some(
        (b) =>
          b.direction &&
          (!b.translate || b.level || (b.direction === 'tangent' && b.offsetMm !== 0)),
      )
    )
      ctx.addIssue({ code: 'custom', message: 'Use one valid direction reference.' });
    if (links.length > 1 && links.some(({ translate }) => translate))
      ctx.addIssue({ code: 'custom', message: 'A translated shape can have one line reference.' });
  });

export type PointLineReference = z.infer<typeof pointLineReferenceSchema>;
export type PointLineBinding = z.infer<typeof pointLineBindingSchema>;
export type ResolvedBinding = Readonly<{
  source: readonly ShirtPoint[];
  base: ShirtPoint;
  target: ShirtPoint;
  lengthMm: number;
  stationMm: number;
}>;

export type BoundaryReference = Extract<PointLineReference, { kind: 'boundary' }>;
export type ReferencePath = Readonly<{ points: readonly ShirtPoint[]; insideSign?: number }>;

export function referenceKey(reference: PointLineReference) {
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
  rule: Pick<PointLineBinding, 'station' | 'offsetMm' | 'fromEnd'>,
): ResolvedBinding | undefined {
  if (!reference) return;
  const path = pathOf(reference.points, false);
  if (!path) return;
  const along =
    rule.station.unit === 'ratio' ? path.total * rule.station.value : rule.station.value;
  const stationMm = rule.fromEnd ? Math.max(0, path.total - along) : along;
  if (
    along < 0 ||
    along > path.total + 1e-6 ||
    !Number.isFinite(stationMm) ||
    !Number.isFinite(rule.offsetMm) ||
    stationMm < 0 ||
    stationMm > path.total + 1e-6
  )
    return;
  const base = pointAt(path, stationMm);
  const a = pointAt(path, stationMm - 0.02);
  const b = pointAt(path, stationMm + 0.02);
  const width = dist(a, b);
  if (width <= 1e-8) return;
  return {
    source: reference.points,
    base,
    lengthMm: path.total,
    stationMm,
    target: {
      x: base.x - ((b.y - a.y) / width) * rule.offsetMm,
      y: base.y + ((b.x - a.x) / width) * rule.offsetMm,
    },
  };
}

export function applyPointLineBindings(
  points: readonly ShirtPoint[],
  bindings: readonly PointLineBinding[],
  getReference: (reference: PointLineReference) => ReferencePath | undefined,
) {
  function resolve(binding: PointLineBinding) {
    const ref = getReference(binding.reference);
    if (!binding.level) return resolvePointLineBinding(ref, binding);
    const level = getReference(binding.level.reference)?.points;
    const at = binding.level.end ? level?.at(-1) : level?.[0];
    if (!at || !ref) return;
    const y = at.y - binding.level.dropMm;
    let length = 0,
      hit: number | undefined;
    for (let i = 1; i < ref.points.length; i++) {
      const a = ref.points[i - 1]!,
        b = ref.points[i]!,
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
    if (hit === undefined) return;
    const resolved = resolvePointLineBinding(ref, {
      station: { unit: 'mm', value: hit },
      offsetMm: 0,
    });
    return resolved && { ...resolved, target: { x: resolved.base.x + binding.offsetMm, y } };
  }
  const results = bindings.map((binding) => ({
    binding,
    geometry: points[binding.index] && resolve(binding),
  }));
  const translation = results.find(({ binding, geometry }) => binding.translate && geometry);
  if (translation?.geometry) {
    const source = points[translation.binding.index]!;
    const target = translation.geometry.target;
    const { direction, reverseDirection, index } = translation.binding;
    if (direction && points.length === 2) {
      const other = points[1 - index]!;
      const { source: rail, stationMm } = translation.geometry;
      const path = pathOf(rail, false)!;
      const a = pointAt(path, stationMm - 0.02),
        b = pointAt(path, stationMm + 0.02);
      const factor = (dist(source, other) / dist(a, b)) * (reverseDirection ? -1 : 1);
      const dx = (b.x - a.x) * factor,
        dy = (b.y - a.y) * factor;
      const end =
        direction === 'perpendicular'
          ? { x: target.x - dy, y: target.y + dx }
          : { x: target.x + dx, y: target.y + dy };
      return { points: index === 0 ? [target, end] : [end, target], results };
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
