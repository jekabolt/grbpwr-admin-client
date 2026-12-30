import { Clipper, FillRule } from 'clipper2-js';
import { Vector3 } from 'three';
import { distanceToPolyline, pointInRing } from 'lib/grade-map/geom';
import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import { signedArea } from 'lib/pattern-import/write/geom';
import { clipperEdgePath } from './edge-treatment-geometry';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { zipperInstallationLayout } from './zipper-installation';

export type ZipperFold = Readonly<{
  id: string;
  path: readonly ShirtPoint[];
  sections: readonly Readonly<{ axis: ShirtPoint; inward: ShirtPoint; blend: number }>[];
  returnMm: number;
}>;

type Construction = Readonly<{ outline: readonly ShirtPoint[]; folds: readonly ZipperFold[] }>;
const distance = (a: ShirtPoint, b: ShirtPoint) => Math.hypot(a.x - b.x, a.y - b.y);
const move = (point: ShirtPoint, inward: ShirtPoint, mm: number) => ({
  x: point.x + inward.x * mm,
  y: point.y + inward.y * mm,
});
const interpolate = (a: ShirtPoint, b: ShirtPoint, t: number) => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** Retain the source cut and add only missing allowance for the folded return. */
export function zipperFoldConstruction(
  fixture: ShirtFixture,
  pieceId: string,
  outline: readonly ShirtPoint[],
): Construction {
  const folds: ZipperFold[] = [];
  const strips: ReturnType<typeof clipperEdgePath>[] = [];
  for (const seam of fixture.seams) {
    const zip = seam.zipper;
    if (!zip) continue;
    const returnMm = Math.min(7, Math.max(3, (zip.settings.tapeMm - zip.settings.teethMm) / 3));
    for (const { key, folds: candidates } of zipperInstallationLayout(
      fixture,
      seam,
      pieceId,
      zip,
    )) {
      for (const { axis, endDistanceMm } of candidates) {
        if (axis.length < 3) continue;
        const turnInMm = Math.min(
          16,
          0.21 * endDistanceMm.reduce((max, value) => Math.max(max, 2 * value), 0),
        );
        const sections = axis.map(({ section: { point, inward }, at }, i) => {
          const blend = Math.min(1, endDistanceMm[i]! / turnInMm);
          return { axis: interpolate(point, at, blend), inward, blend, point };
        });
        if (!sections.some(({ blend }) => blend > 0.4)) continue;
        const flange = sections.map(({ axis, inward, blend }) =>
          move(axis, inward, -returnMm * blend),
        );
        const join = sections.map(({ point, inward }) => move(point, inward, 1.1));
        const ribbon = [...join, ...flange.reverse()];
        if (Math.abs(signedArea(ribbon)) < 0.02) continue;
        // A tight concavity can make a short offset double back. Each crease station
        // must still lie in the finished shell and allow two cloth faces at its hinge.
        const path = sections.filter(({ blend }) => blend >= 0.25).map(({ axis }) => axis);
        if (path.length < 2) continue;
        strips.push(clipperEdgePath(ribbon));
        folds.push({
          id: `${seam.id}:${key}`,
          path,
          sections,
          returnMm,
        });
      }
    }
  }
  if (!strips.length) return { outline, folds: [] };
  const result = Clipper.Union([clipperEdgePath(outline), ...strips], [], FillRule.NonZero);
  if (result.length !== 1 || result[0]!.length < 3) return { outline, folds: [] };
  // A union can return a shared strip endpoint twice. Remove zero-length
  // edges only on the generated integer path, never on the source stations.
  const path = result[0]!;
  const unique = path.filter(({ x, y }, i) => {
    const next = path[(i + 1) % path.length]!;
    return x !== next.x || y !== next.y;
  });
  if (unique.length < 3) throw Error('The zipper fold has no usable cut outline.');
  const cut = unique.map(({ x, y }) => ({
    x: Number(x) / OFFSET_SCALE,
    y: Number(y) / OFFSET_SCALE,
  }));
  if (Math.sign(signedArea(cut)) !== Math.sign(signedArea(outline))) cut.reverse();
  const active = folds.filter(({ path }) =>
    path.every((point) => pointInRing(point, cut) && distanceToPolyline(point, cut, true) > 0.15),
  );
  if (!active.length) return { outline, folds: [] };
  const changed = Math.abs(signedArea(cut)) > Math.abs(signedArea(outline)) + 0.05;
  return { outline: changed ? cut : outline, folds: active };
}

/** A mounting stitch holds the turned allowance against its own shell. */
export function zipperFoldStitches(fold: ZipperFold, cut: readonly ShirtPoint[]) {
  const pairs: (readonly [ShirtPoint, ShirtPoint])[] = [];
  let previous: ShirtPoint | undefined;
  for (const { axis, inward, blend } of fold.sections) {
    if (blend < 0.8 || (previous && distance(axis, previous) < 14)) continue;
    const width = fold.returnMm * 0.7 * blend;
    const upper = move(axis, inward, width * 0.74);
    const lower = move(axis, inward, -width);
    if (
      [upper, lower].some(
        (point) => !pointInRing(point, cut) || distanceToPolyline(point, cut, true) < 0.35,
      )
    )
      continue;
    pairs.push([upper, lower]);
    previous = axis;
  }
  return pairs;
}

/** Start the true cloth return turned under. The native hinge retains this rest fold. */
export function zipperFoldPosition(fold: ZipperFold, point: ShirtPoint) {
  let nearest: { distance: number; outward: number; inward: ShirtPoint; blend: number } | undefined;
  for (let i = 1; i < fold.sections.length; i++) {
    const a = fold.sections[i - 1]!;
    const b = fold.sections[i]!;
    const dx = b.axis.x - a.axis.x;
    const dy = b.axis.y - a.axis.y;
    const squared = dx * dx + dy * dy;
    if (squared <= 1e-10) continue;
    const projection = ((point.x - a.axis.x) * dx + (point.y - a.axis.y) * dy) / squared;
    const t = Math.min(1, Math.max(0, projection));
    const foot = interpolate(a.axis, b.axis, t);
    const gap = distance(point, foot);
    if (nearest && gap >= nearest.distance) continue;
    const normal = interpolate(a.inward, b.inward, t);
    const length = Math.hypot(normal.x, normal.y);
    if (length < 0.1) continue;
    const inward = { x: normal.x / length, y: normal.y / length };
    const outward = (foot.x - point.x) * inward.x + (foot.y - point.y) * inward.y;
    const blend = a.blend + (b.blend - a.blend) * t;
    nearest = { distance: gap, outward, inward, blend };
  }
  if (!nearest || nearest.outward < 0.06 || nearest.distance > fold.returnMm * 1.8) return;
  const { outward, blend, inward } = nearest;
  if (blend <= 0.07 || outward > fold.returnMm * (blend + 0.25)) return;
  const angle = ((144 * Math.PI) / 180) * blend;
  const at = move(point, inward, outward * (1 - Math.cos(angle)));
  return [at.x, at.y, -outward * Math.sin(angle)] as const;
}

/** Rotate the zipper allowance in the material frame after the flat panels are arranged. */
export function applyZipperFoldPose(
  world: Float32Array,
  offset: number,
  flat: readonly (readonly [number, number])[],
  faces: readonly (readonly [number, number, number])[],
  targets: ReadonlyMap<number, readonly [number, number, number]>,
) {
  const basis = new Map<number, { dx: Vector3; dy: Vector3; area: number }>();
  const edgeU = new Vector3();
  const edgeV = new Vector3();
  const dx = new Vector3();
  const dy = new Vector3();
  const result = new Vector3();
  const normal = new Vector3();
  for (const [i, j, k] of faces) {
    if (!targets.has(i) && !targets.has(j) && !targets.has(k)) continue;
    const [u, v] = flat[i]!;
    const [x, y] = flat[j]!;
    const [p, q] = flat[k]!;
    const area = (x - u) * (q - v) - (p - u) * (y - v);
    if (area <= 1e-8) continue;
    result.fromArray(world, (i + offset) * 4);
    edgeU.fromArray(world, (j + offset) * 4).sub(result);
    edgeV.fromArray(world, (k + offset) * 4).sub(result);
    dx.copy(edgeU)
      .multiplyScalar(q - v)
      .addScaledVector(edgeV, v - y);
    dy.copy(edgeV)
      .multiplyScalar(x - u)
      .addScaledVector(edgeU, u - p);
    for (const vertex of [i, j, k]) {
      if (!targets.has(vertex)) continue;
      const axes = basis.get(vertex) ?? { dx: new Vector3(), dy: new Vector3(), area: 0 };
      axes.dx.add(dx);
      axes.dy.add(dy);
      axes.area += area;
      basis.set(vertex, axes);
    }
  }
  for (const [index, [x, y, z]] of targets) {
    const axes = basis.get(index);
    if (!axes) continue;
    const [u, v] = flat[index]!;
    const at = (index + offset) * 4;
    normal.crossVectors(axes.dx, axes.dy).normalize();
    result
      .fromArray(world, at)
      .addScaledVector(axes.dx, (x - u) / axes.area)
      .addScaledVector(axes.dy, (y - v) / axes.area)
      .addScaledVector(normal, z / 1000);
    world.set(result.toArray(), at);
  }
}
