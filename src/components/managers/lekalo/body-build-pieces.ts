import {
  measurementSurfacePhysicalPieceBasisV1,
  type MeasurementSurfacePatternPieceV1,
} from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import * as THREE from 'three';
import type { StandingPiece } from './body-build-slices';

/** A pattern piece with every point known both on the board and at its place by the body. */
export type FlyingPiece = StandingPiece &
  Readonly<{
    id: string;
    /** Board millimetres, Y up. */
    flat: readonly (readonly [number, number])[];
    placed: readonly THREE.Vector3[];
    indices: readonly number[];
    rings: readonly (readonly number[])[];
    normal: THREE.Vector3;
    /** The box the 3D view fits its camera to. */
    bounds: THREE.Box3;
  }>;

const EDGE_LIFT_M = 0.004;

function flatShape(piece: MeasurementSurfacePatternPieceV1) {
  const contours = (piece.displayContours ?? piece.contours).filter(
    ({ vertices }) => vertices.length > 2,
  );
  const flat: [number, number][] = [];
  const indices: number[] = [];
  const rings = contours.map(({ vertices }) =>
    vertices.map(({ pointMm: { x, y } }) => flat.push([x, y]) - 1),
  );
  const points = (ring: readonly number[]) => ring.map((i) => new THREE.Vector2(...flat[i]!));
  const holes = rings.filter((_, i) => contours[i]!.role === 'hole');
  rings
    .filter((_, i) => contours[i]!.role !== 'hole')
    .forEach((outer, i) => {
      const inside = i ? [] : holes;
      const order = [outer, ...inside].flat();
      for (const face of THREE.ShapeUtils.triangulateShape(points(outer), inside.map(points)))
        indices.push(...face.map((v) => order[v]!));
    });
  return { flat, indices, rings };
}

export function flyingPiece(piece: MeasurementSurfacePatternPieceV1): FlyingPiece | null {
  if (!piece.physicalPlacement) return null;
  const { position, orientation, localPoint } = measurementSurfacePhysicalPieceBasisV1(
    piece.physicalPlacement,
  );
  const folded = piece.placedMesh;
  const { flat, indices, rings } = folded
    ? { flat: folded.flat, indices: folded.indices, rings: folded.boundary }
    : flatShape(piece);
  if (flat.length < 3 || !indices.length) return null;
  const local = folded
    ? folded.placed.map(([x, y, z]) => localPoint({ x: x * 1000, y: y * 1000 }, z))
    : flat.map(([x, y]) => localPoint({ x, y }));
  const box = new THREE.Box3().setFromPoints(local);
  if (!folded) box.max.z += EDGE_LIFT_M;
  const placed = local.map((point) => point.applyQuaternion(orientation).add(position));
  const extent = new THREE.Box3().setFromPoints(placed);
  const center = extent.getCenter(new THREE.Vector3());
  return {
    id: piece.pieceId,
    flat,
    placed,
    indices,
    rings,
    normal: new THREE.Vector3(0, 0, 1).applyQuaternion(orientation),
    bounds: box.applyMatrix4(
      new THREE.Matrix4().compose(position, orientation, new THREE.Vector3(1, 1, 1)),
    ),
    low: extent.min.y,
    high: extent.max.y,
    x: center.x,
    behind: center.z < 0,
  };
}
