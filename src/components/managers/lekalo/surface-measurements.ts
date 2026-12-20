import { wsLocal } from 'lib/workspace/storage';
import { z } from 'zod';
import type {
  MeasurementSurfaceAcceptedClothPointV1,
  MeasurementSurfaceAcceptedClothV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';

import { shirtWorkspaceIdentity, type ShirtFixture } from './fixture';

export type ShirtSurfacePoint = readonly [number, number, number];

const position = z.tuple([z.number(), z.number(), z.number()]);
export const shirtSurfaceMeasurementsSchema = z.array(
  z.object({
    id: z.string().min(1),
    from: position,
    to: position,
  }),
);

export type ShirtSurfaceMeasurement = Readonly<{
  id: string;
  from: ShirtSurfacePoint;
  to: ShirtSurfacePoint;
}>;

export const surfaceMeasurementsKey = (fixture: ShirtFixture) =>
  `lekalo:shirt-surface-measurements:1:${shirtWorkspaceIdentity(fixture)}`;

export function readSurfaceMeasurements(fixture: ShirtFixture): readonly ShirtSurfaceMeasurement[] {
  try {
    return shirtSurfaceMeasurementsSchema.parse(
      JSON.parse(wsLocal.getItem(surfaceMeasurementsKey(fixture)) ?? '[]'),
    );
  } catch {
    return [];
  }
}

export function shirtSurfaceDistanceMm({ from, to }: ShirtSurfaceMeasurement) {
  return 1000 * Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
}

export function worldShirtSurfacePoint(
  cloth: MeasurementSurfaceAcceptedClothV1,
  hit: MeasurementSurfaceAcceptedClothPointV1,
): ShirtSurfacePoint | undefined {
  const offset = hit.triangleIndex * 9;
  if (offset < 0 || offset + 8 >= cloth.positionsM.length) return undefined;
  const positions = cloth.positionsM;
  const [a, b, c] = hit.barycentric;
  const coordinate = (axis: number) =>
    a * positions[offset + axis]! +
    b * positions[offset + axis + 3]! +
    c * positions[offset + axis + 6]!;
  return [coordinate(0), coordinate(1), coordinate(2)];
}
