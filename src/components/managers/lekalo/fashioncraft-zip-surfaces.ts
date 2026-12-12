import type { MeasurementSurfaceClothZipMeshV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-zip-v1';
import type { ShirtFixture } from './fixture';
import {
  locateFashionCraftAttachment,
  type FashionCraftAttachment,
} from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import {
  zipperInstallationLayout,
  zipperLaneColor,
  zipLaneStyle,
  type ZipVertex,
} from './zipper-installation';
import type { Zipper } from './zipper';

type Surface = Omit<MeasurementSurfaceClothZipMeshV1, 'positionsM'>;
type Corner = { base: FashionCraftAttachment; offset: FashionCraftAttachment; liftM: number };
type BoundSurface = { surface: Surface; vertices: Corner[] };

function bindSurfacePoint(
  input: FashionCraftInput,
  pieceId: string,
  vertex: ZipVertex,
  anchors: Map<ZipVertex['section'], FashionCraftAttachment | undefined>,
): Corner | undefined {
  const { section, at, heightMm } = vertex;
  const { point, inward } = section;
  if (!anchors.has(section)) {
    let base: FashionCraftAttachment | undefined;
    // At some DXF corners the tessellated sewing line falls just outside the original trace.
    // Sample into its own panel, then extend the local tangent across the seam for the overlap.
    for (const mm of [0, 0.3, 0.85, 2, 4, 7]) {
      base = locateFashionCraftAttachment(input, pieceId, [
        (point.x + mm * inward.x) / 1000,
        (point.y + mm * inward.y) / 1000,
      ]);
      if (base) break;
    }
    anchors.set(section, base);
  }
  const base = anchors.get(section);
  if (!base) return;
  const [a, b, c] = base.vertices.map((index) => input.vertices[index]!.flat);
  const ax = a![0] - c![0],
    ay = a![1] - c![1];
  const bx = b![0] - c![0],
    by = b![1] - c![1];
  const determinant = ax * by - ay * bx;
  if (Math.abs(determinant) < 1e-14) return;
  const x = at.x / 1000 - c![0],
    y = at.y / 1000 - c![1];
  const u = (x * by - y * bx) / determinant;
  const v = (y * ax - x * ay) / determinant;
  const weights = [u, v, 1 - u - v] as const;
  const reached =
    heightMm >= 0 && Math.min(...weights) < -0.02
      ? locateFashionCraftAttachment(input, pieceId, [at.x / 1000, at.y / 1000])
      : undefined;
  return { base, offset: reached ?? { vertices: base.vertices, weights }, liftM: heightMm / 1000 };
}

export function prepareFashionCraftZipSurfaces(
  fixture: ShirtFixture,
  input: FashionCraftInput,
): BoundSurface[] {
  return fixture.seams.flatMap((seam) => {
    const zip = seam.zipper;
    if (!zip) return [];
    return fixture.pieces.flatMap(({ pieceId }) =>
      zipperInstallationLayout(fixture, seam, pieceId, zip).flatMap(({ key, faces }) => {
        const cache = new Map<ZipVertex['section'], FashionCraftAttachment | undefined>();
        const byLane = new Map<keyof typeof zipLaneStyle, Corner[]>();
        for (const { lane, vertices } of faces) {
          if (lane === 'cover' && input.zipperClothFolds?.includes(`${pieceId}:${seam.id}:${key}`)) continue;
          const points = vertices.map((vertex) => bindSurfacePoint(input, pieceId, vertex, cache));
          if (points.some((point) => !point)) continue;
          const corners = byLane.get(lane) ?? [];
          for (let index = 2; index < points.length; index++)
            corners.push(points[0]!, points[index - 1]!, points[index]!);
          byLane.set(lane, corners);
        }
        return Array.from(byLane, ([lane, vertices]) => {
          const { name, roughness, metalness } = zipLaneStyle[lane];
          return {
            surface: {
              key: zip.group + ':' + seam.id + ':' + pieceId + ':' + key + ':' + lane,
              zipperId: zip.group,
              installation: zip.settings.installation,
              teeth: zip.settings.teeth,
              part: lane,
              name,
              color: Number.parseInt(zipperLaneColor(zip, lane).slice(1), 16),
              roughness,
              metalness: lane === 'teeth' && zip.settings.teeth === 'Metal' ? 0.7 : metalness,
              clothPieceId: lane === 'cover' ? pieceId : undefined,
            },
            vertices,
          };
        });
      }),
    );
  });
}

export function remapFashionCraftZipSurfaces(
  surfaces: readonly BoundSurface[],
  remap: (point: FashionCraftAttachment) => FashionCraftAttachment,
) {
  return surfaces.map(({ surface, vertices }) => ({
    surface,
    vertices: vertices.map(({ base, offset, liftM }) => ({
      base: remap(base),
      offset: remap(offset),
      liftM,
    })),
  }));
}

export function projectFashionCraftZipSurfaces(
  surfaces: readonly BoundSurface[],
  positions: Float32Array,
  normalAt: (vertex: number, axis: number) => number,
): MeasurementSurfaceClothZipMeshV1[] {
  return surfaces.flatMap(({ surface, vertices }) => {
    const world: number[] = [];
    for (let i = 0; i < vertices.length; i += 3) {
      const corners = vertices.slice(i, i + 3);
      if (
        corners.some(({ base, offset }) =>
          [base, offset].some(({ vertices }) =>
            vertices.some((index) => index * 3 >= positions.length),
          ),
        )
      )
        continue;
      for (const { base, offset, liftM } of corners) {
        const components = [0, 0, 0];
        for (let axis = 0; axis < 3; axis++)
          components[axis] = base.vertices.reduce(
            (sum, index, corner) => sum + base.weights[corner]! * normalAt(index, axis),
            0,
          );
        const length = Math.hypot(...components) || 1;
        for (let axis = 0; axis < 3; axis++) {
          const point = offset.vertices.reduce(
            (sum, index, corner) => sum + offset.weights[corner]! * positions[index * 3 + axis]!,
            0,
          );
          world.push(point + (liftM * components[axis]!) / length);
        }
      }
    }
    return world.length ? [{ ...surface, positionsM: Float32Array.from(world) }] : [];
  });
}
