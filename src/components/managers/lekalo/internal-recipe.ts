import { dist } from 'lib/grade-map/geom';
import type { ShirtPoint as Point } from './fixture';
import { parallelPatternPath } from './precision-pattern-geometry';
import { ringSelfIntersects } from 'lib/fusing-dxf/spline';

import { z } from 'zod';
import { pointLineReferenceSchema } from './point-line-binding';
export const recipeSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('pocket'),
    width: z.number().positive(),
    height: z.number().positive(),
    corner: z.number().nonnegative(),
    angle: z.number().finite(),
  }),
  z.strictObject({
    kind: z.literal('topstitch'),
    reference: pointLineReferenceSchema,
    distance: z.number().finite(),
    group: z.string().min(1),
    order: z.number().int().nonnegative(),
  }),
  z.strictObject({
    kind: z.literal('pleat'),
    group: z.string().min(1),
    order: z.number().int().min(0).max(2),
    depth: z.number().positive(),
    side: z.union([z.literal(-1), z.literal(1)]),
  }),
]);
export type Recipe = z.infer<typeof recipeSchema>;

export function stitchOffset(points: readonly Point[], gap: number): Point[] {
  if (points.length < 2 || !Number.isFinite(gap)) return [];
  if (!gap) return [...points];
  if (dist(points[0]!, points.at(-1)!) > 0.0001)
    return parallelPatternPath(points, Math.abs(gap), gap > 0 ? 'left' : 'right') ?? [];
  const ring = points.slice(0, -1);
  const result: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const prev = ring[(i + ring.length - 1) % ring.length]!,
      next = ring[(i + 1) % ring.length]!;
    const shifted = parallelPatternPath(
      [prev, ring[i]!, next],
      Math.abs(gap),
      gap > 0 ? 'left' : 'right',
    );
    if (!shifted) return [];
    result.push(shifted[1]!);
  }
  if (ringSelfIntersects(result)) return [];
  return [...result, result[0]!];
}

export function pocketPoints(
  origin: Point,
  { width, height, corner, angle }: Extract<Recipe, { kind: 'pocket' }>,
) {
  const a = (angle * Math.PI) / 180;
  return [
    [0, 0],
    [width, 0],
    ...(corner
      ? [
          [width, height - corner],
          [width - corner, height],
          [corner, height],
          [0, height - corner],
        ]
      : [
          [width, height],
          [0, height],
        ]),
  ]
    .filter(([x, y], i, all) => !i || all[i - 1]![0] !== x || all[i - 1]![1] !== y)
    .map(([x = 0, y = 0]) => ({
      x: origin.x + x * Math.cos(a) + y * Math.sin(a),
      y: origin.y + x * Math.sin(a) - y * Math.cos(a),
    }));
}
