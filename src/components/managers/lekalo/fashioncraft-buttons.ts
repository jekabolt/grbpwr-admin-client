import { Quaternion, Triangle, Vector3 } from 'three';
import { surfaceButtonOval } from 'components/managers/lekalo/vendor/components/shared/measurement-surface-cloth-button-v1';
import type { MeasurementSurfaceClothButtonV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { fashionCraftAttachment, type FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { type FastenerFinish } from './button-finishing';
import {
  canonicalPlacketFasteners,
  canonicalPlacketMarks,
  fastenerPoint,
  replacesCanonicalPlacket,
} from './fasteners';

type Triple = readonly [number, number, number];
type AxisMix = readonly [number, number];
type Anchor = FashionCraftAttachment;
type ButtonAnchor = Anchor & Readonly<{ axis?: AxisMix }>;

function buttonAnchor(
  input: FashionCraftInput,
  panelId: string,
  point: readonly [number, number],
): ButtonAnchor {
  const anchor = fashionCraftAttachment(input, panelId, point);
  const [a, b, c] = anchor.vertices.map((index) => input.vertices[index]!.flat);
  const [bx, by] = [b![0] - a![0], b![1] - a![1]];
  const [cx, cy] = [c![0] - a![0], c![1] - a![1]];
  const determinant = bx * cy - by * cx;
  return Math.abs(determinant) > 1e-14
    ? { ...anchor, axis: [cy / determinant, -by / determinant] }
    : anchor;
}

type Button = Readonly<{
  id: string;
  a: ButtonAnchor;
  b: ButtonAnchor;
  radiusM: number;
  pieceId?: string;
  eyePieceId?: string;
  initiallyOpen?: boolean;
  finish?: FastenerFinish;
}>;

/** Attach saved fasteners and the closure pairs marked on the original DXF. */
export function prepareFashionCraftButtons(
  fixture: ShirtFixture,
  input: FashionCraftInput,
): readonly Button[] {
  const authored = (fixture.authoredFasteners ?? []).map(
    ({ id, a, b, diameterMm, initiallyOpen, finish }) => {
      const button = fastenerPoint(fixture, a);
      const eye = fastenerPoint(fixture, b);
      return {
        id,
        initiallyOpen,
        finish,
        pieceId: a.pieceId,
        eyePieceId: b.pieceId,
        a: buttonAnchor(input, a.pieceId, [button.x * 0.001, button.y * 0.001]),
        b: buttonAnchor(input, b.pieceId, [eye.x * 0.001, eye.y * 0.001]),
        radiusM: diameterMm * 0.0005,
      };
    },
  );
  if (!fixture.panelLayout?.buttonRow || replacesCanonicalPlacket(fixture.authoredFasteners ?? []))
    return authored;
  // the garment's own closure: its button end lies on one piece, its buttonhole end on the other
  const closures = canonicalPlacketFasteners(fixture);
  if (!closures.length) return authored;
  const {
    a: { pieceId: buttonPiece },
    b: { pieceId: holePiece },
  } = closures[0]!;
  const buttons = canonicalPlacketMarks(fixture, buttonPiece);
  const holes = canonicalPlacketMarks(fixture, holePiece);
  const canonical = buttons.map(({ at, sizeMm }, index) => {
    const hole = holes[index]!;
    return {
      id: closures[index]!.id,
      pieceId: buttonPiece,
      eyePieceId: holePiece,
      a: fashionCraftAttachment(input, buttonPiece, [at.x * 0.001, at.y * 0.001]),
      b: fashionCraftAttachment(input, holePiece, [hole.at.x * 0.001, hole.at.y * 0.001]),
      radiusM: sizeMm! * 0.0005,
    };
  });
  return [...canonical.filter(({ id }) => !authored.some((item) => item.id === id)), ...authored];
}

type ButtonSurface = {
  positionsM: Float32Array;
  patternPositionsMm?: Float32Array;
  ranges: readonly { patternPieceId?: string; triangleOffset: number; triangleCount: number }[];
  nearestBody: (x: number, y: number, z: number) => readonly number[] | undefined;
};

// During assembly the hole may already be less than a diameter away
// while daylight still separates the two cuts. Test the actual eye panel
// at the sewn point, including a flap approaching over the face of the cap.
function meetsButton(
  surface: ButtonSurface,
  pieceId: string,
  sewn: Vector3,
  radius: number,
  outward: Vector3,
) {
  const triangle = new Triangle(),
    hit = new Vector3(),
    closest = new Vector3();
  const radiusSq = radius * radius;
  let best = Infinity;
  for (const range of surface.ranges) {
    if (range.patternPieceId !== pieceId) continue;
    const end = (range.triangleOffset + range.triangleCount) * 9;
    for (let i = range.triangleOffset * 9; i < end; i += 9) {
      triangle.a.fromArray(surface.positionsM, i);
      triangle.b.fromArray(surface.positionsM, i + 3);
      triangle.c.fromArray(surface.positionsM, i + 6);
      triangle.closestPointToPoint(sewn, hit);
      const distanceSq = sewn.distanceToSquared(hit);
      if (distanceSq <= radiusSq) return true;
      if (distanceSq < best) {
        best = distanceSq;
        closest.copy(hit);
      }
    }
  }
  if (best > 4 * radiusSq) return false;
  // A flap already over the button can cover it before the hole centres
  // align. Measure its sideways clearance along the outward axis only.
  closest.sub(sewn);
  closest.addScaledVector(outward, -Math.min(radius, Math.max(0, closest.dot(outward))));
  return closest.lengthSq() <= radiusSq;
}

/** Seat the rigid cap against the rendered fabric inside its footprint. Trace
 * only the two cuts joined here, never a sleeve or collar passing in front. */
function capSupport(
  surface: Omit<ButtonSurface, 'nearestBody'>,
  center: Vector3,
  normal: Vector3,
  stitchAxis: Vector3,
  radius: number,
  pieceId: string | undefined,
  eyeId: string | undefined,
  outward?: Vector3,
  style?: string,
  fallbackAxis?: Triple,
) {
  const { positionsM: p, patternPositionsMm: flat } = surface;
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3();
  const avg = new Vector3(),
    eye = new Vector3();
  const reference = outward?.lengthSq() ? outward : normal;
  const toward = new Vector3(),
    eyeToward = new Vector3();
  const ray = new Vector3(),
    temp = new Vector3();
  let sides = 0,
    eyeSides = 0;
  const nearby: number[] = [];
  const support = 8 * radius;
  for (const range of surface.ranges) {
    if (range.patternPieceId !== pieceId && (!eyeId || range.patternPieceId !== eyeId)) continue;
    const end = (range.triangleOffset + range.triangleCount) * 9;
    for (let i = range.triangleOffset * 9; i < end; i += 9) {
      a.fromArray(p, i);
      b.fromArray(p, i + 3);
      c.fromArray(p, i + 6);
      const distance = hit
        .addVectors(a, b)
        .add(c)
        .multiplyScalar(1 / 3)
        .distanceTo(center);
      if (distance < support) {
        // A dent can turn the single triangle at a hole inside out. Use an
        // area-weighted patch of the joined cuts for the outward direction.
        const weight = 1 - distance / support;
        b.sub(a);
        c.sub(a);
        let winding = 1;
        if (flat) {
          // The hole supports a closed cap, but only the sewn patch turns
          // its thread. Average the cut's X direction over the patch to
          // avoid spinning with one dented or nearly edge-on triangle.
          const j = (i / 3) * 2;
          const bx = flat[j + 2]! - flat[j]!,
            by = flat[j + 3]! - flat[j + 1]!;
          const cx = flat[j + 4]! - flat[j]!,
            cy = flat[j + 5]! - flat[j + 1]!;
          // The reciprocal chart area in dP/dX cancels its area weight.
          winding = Math.sign(bx * cy - by * cx) || 1;
          if (range.patternPieceId === pieceId) {
            const signed = weight * winding;
            stitchAxis.addScaledVector(b, cy * signed).addScaledVector(c, -by * signed);
          }
        }
        const patch = range.patternPieceId === pieceId ? avg : eye;
        // A ray through the centre can meet both sides of one folded
        // cut. Only then orient its faces consistently before averaging.
        ray.subVectors(center, a);
        const u = temp.crossVectors(ray, c).dot(reference);
        const v = temp.crossVectors(b, ray).dot(reference);
        const d = b.cross(c).dot(reference);
        patch.addScaledVector(b, weight * winding);
        const aligned = patch === avg ? toward : eyeToward;
        aligned.addScaledVector(b, d < 0 ? -weight : weight);
        if (d && u * d >= 0 && v * d >= 0 && (d - u - v) * d >= 0) {
          const side = d * winding < 0 ? 1 : 2;
          if (patch === avg) sides |= side;
          else eyeSides |= side;
        }
        nearby.push(i);
      } else if (
        distance <
        2 * radius + Math.max(a.distanceTo(hit), b.distanceTo(hit), c.distanceTo(hit))
      ) {
        nearby.push(i);
      }
    }
  }
  // Mirrored cuts can face opposite ways. Align their patches before
  // averaging, then choose the outside from the body or the visible cap.
  if (sides === 3) avg.copy(toward);
  if (eyeSides === 3) eye.copy(eyeToward);
  avg.addScaledVector(eye, avg.dot(eye) < 0 ? -1 : 1);
  if (outward && avg.dot(outward) < 0) avg.negate();
  if (avg.lengthSq()) normal.copy(avg).normalize();
  // Maximum height of a triangle over a disc occurs at a vertex, an edge
  // crossing the rim, or the uphill point of the rim inside the triangle.
  const r2 = radius * radius;
  const edge = new Vector3(),
    face = new Vector3(),
    top = new Vector3();
  const axis = new Vector3(),
    dir = new Vector3();
  // Map the ellipse back to the unit aspect ratio in the plane of the
  // head. The existing rim, edge and uphill tests then preserve height.
  const oval = surfaceButtonOval(style);
  const wide = new Vector3(),
    narrow = new Vector3();
  const toDisc =
    oval &&
    ((v: Vector3) => {
      v.addScaledVector(wide, v.dot(wide) * (1 / oval.width - 1));
      v.addScaledVector(narrow, v.dot(narrow) * (1 / oval.depth - 1));
    });
  const penetration = (n: Vector3) => {
    if (oval) {
      // Each candidate tilt changes the projection of the sewing direction.
      wide.copy(stitchAxis).projectOnPlane(n);
      if (wide.lengthSq() <= 1e-16) {
        if (fallbackAxis) wide.fromArray(fallbackAxis).projectOnPlane(n);
        else wide.setScalar(0);
      }
      if (wide.lengthSq() > 0) wide.normalize();
      else
        wide
          .set(1, 0, 0)
          .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), n));
      narrow.crossVectors(wide, n);
    }
    let high = 0;
    function segment(u: Vector3, v: Vector3) {
      const z = n.dot(u);
      const c = u.lengthSq() - z * z - r2;
      if (c <= 0) high = Math.max(high, z);
      edge.subVectors(v, u);
      const dz = n.dot(edge);
      const a = edge.lengthSq() - dz * dz;
      const b = u.dot(edge) - z * dz;
      const disc = b * b - a * c;
      if (disc < 0 || a <= 1e-18) return;
      const root = Math.sqrt(disc);
      for (const t of [(-b - root) / a, (-b + root) / a])
        if (t >= 0 && t <= 1) high = Math.max(high, z + t * dz);
    }

    for (const i of nearby) {
      a.fromArray(p, i).sub(center);
      b.fromArray(p, i + 3).sub(center);
      c.fromArray(p, i + 6).sub(center);
      if (toDisc) {
        toDisc(a);
        toDisc(b);
        toDisc(c);
      }
      const za = a.dot(n),
        zb = b.dot(n),
        zc = c.dot(n);
      if (Math.max(za, zb, zc) <= high || Math.min(za, zb, zc) > 3 * radius) continue;
      segment(a, b);
      segment(b, c);
      segment(c, a);
      face.subVectors(b, a).cross(edge.subVectors(c, a));
      const dn = face.dot(n);
      if (Math.abs(dn) < 1e-16) continue;
      top
        .copy(face)
        .addScaledVector(n, -dn)
        .normalize()
        .multiplyScalar(-Math.sign(dn) * radius);
      const z = (face.dot(a) - face.dot(top)) / dn;
      if (z > high && Triangle.containsPoint(top.addScaledVector(n, z), a, b, c)) high = z;
    }
    return high;
  };

  let best = penetration(normal);
  if (best < radius * 0.04) return best;
  // A rigid head can pivot around its stitch. Prefer the shortest attached
  // thread while keeping the head facing out of the surrounding panel.
  const original = normal.clone();
  let cost = best;
  const x = new Vector3(),
    y = new Vector3();
  for (const tilt of [0.46, 0.2, 0.08]) {
    axis.copy(normal);
    x.set(0, 1, 0);
    if (Math.abs(axis.y) > 0.9) x.set(1, 0, 0);
    x.cross(axis).normalize();
    y.crossVectors(axis, x);
    for (let i = 0; i < 8; i++) {
      const t = (2 * Math.PI * i) / 8;
      dir
        .copy(axis)
        .addScaledVector(x, tilt * Math.cos(t))
        .addScaledVector(y, tilt * Math.sin(t))
        .normalize();
      const rise = penetration(dir);
      const score = rise + 2 * radius * (1 - dir.dot(original));
      if (score >= cost) continue;
      cost = score;
      best = rise;
      normal.copy(dir);
    }
  }
  return best;
}

// Both heads share the fastening but sit on opposite sides, with
// independent diameters, tilt and support against the visible plies.
function seatCap(
  cap: MeasurementSurfaceClothButtonV1,
  surface: Omit<ButtonSurface, 'nearestBody'> | undefined,
  outward?: Vector3,
): MeasurementSurfaceClothButtonV1 {
  if (!surface) return { ...cap, standOffM: 0 };
  const normal = new Vector3(...cap.normal);
  const axis = new Vector3();
  const standOffM = capSupport(
    surface,
    new Vector3(...cap.positionM),
    normal,
    axis,
    cap.radiusM,
    cap.sewnPieceId,
    cap.through?.pieceId,
    outward,
    cap.style,
    cap.tangent,
  );
  axis.projectOnPlane(normal);
  return {
    ...cap,
    standOffM,
    normal: normal.toArray() as Triple,
    tangent: axis.lengthSq() > 1e-16 ? (axis.normalize().toArray() as Triple) : cap.tangent,
  };
}

/** A hidden placket cannot hold up the cap or display its own hardware.
 * The current draw positions also work on restored frames with no live session. */
export function visibleButton(
  button: MeasurementSurfaceClothButtonV1,
  surface: Omit<ButtonSurface, 'nearestBody'>,
  hidden: ReadonlySet<string>,
): MeasurementSurfaceClothButtonV1 | undefined {
  const { sewnPieceId, through } = button;
  if (!sewnPieceId) return button;
  if (hidden.has(sewnPieceId)) return;
  if (!through || !hidden.has(through.pieceId)) return button;
  return seatCap(
    { ...button, positionM: through.sewnPositionM, through: undefined },
    surface,
    new Vector3(...button.normal),
  );
}

export function fashionCraftButtonMarkers(
  buttons: readonly Button[],
  indexed: Float32Array,
  closed: ReadonlySet<string>,
  vertexNormal?: (vertex: number, axis: number) => number,
  surface?: ButtonSurface,
): readonly MeasurementSurfaceClothButtonV1[] {
  function position({ vertices, weights }: Anchor) {
    const point = new Vector3();
    vertices.forEach((v, i) =>
      point.addScaledVector(new Vector3().fromArray(indexed, 3 * v), weights[i]!),
    );
    return point;
  }

  function orientation({ vertices, weights, axis }: ButtonAnchor, at: Vector3) {
    const [a, b, c] = vertices.map((v) => new Vector3().fromArray(indexed, 3 * v));
    const u = b!.sub(a!),
      v = c!.sub(a!);
    const n = new Vector3();
    if (vertexNormal) {
      vertices.forEach((vertex, i) =>
        n.addScaledVector(
          new Vector3(vertexNormal(vertex, 0), vertexNormal(vertex, 1), vertexNormal(vertex, 2)),
          weights[i]!,
        ),
      );
    }
    if (!n.lengthSq()) n.crossVectors(u, v);
    if (!n.lengthSq()) return;
    n.normalize();
    const body = surface?.nearestBody(at.x, at.y, at.z);
    const outward = body && at.clone().sub(new Vector3().fromArray(body));
    if (outward && outward.dot(n) < 0) n.negate();
    const tangent =
      axis && u.multiplyScalar(axis[0]).addScaledVector(v, axis[1]).projectOnPlane(n).normalize();
    return {
      outward,
      normal: n.toArray() as Triple,
      tangent: tangent?.toArray() as Triple | undefined,
    };
  }

  return buttons.flatMap(({ id, a, b, radiusM, finish, pieceId, eyePieceId }) => {
    const button = position(a);
    const eye = position(b);
    // A requested fastening starts on its sewn side. Only test the
    // approaching fabric while the eye is between one and two radii away.
    const gapSq = button.distanceToSquared(eye);
    const requested = closed.has(id);
    let reachesEye = requested && gapSq <= radiusM * radiusM;
    if (requested && !reachesEye && surface && eyePieceId && gapSq <= (2 * radiusM) ** 2) {
      const front = orientation(a, button);
      if (front) {
        const axis = front.outward?.normalize() ?? new Vector3(...front.normal);
        reachesEye = meetsButton(surface, eyePieceId, button, radiusM, axis);
      }
    }
    const anchor = reachesEye ? eye : button;
    const outer = orientation(reachesEye ? b : a, anchor);
    if (!outer) return [];
    const sewnPositionM = button.toArray() as Triple;
    const through =
      reachesEye && eyePieceId && eyePieceId !== pieceId
        ? { pieceId: eyePieceId, sewnPositionM }
        : undefined;
    const head = seatCap(
      {
        id,
        radiusM,
        through,
        positionM: anchor.toArray() as Triple,
        normal: outer.normal,
        tangent: outer.tangent,
        shadePieceId: finish ? undefined : pieceId,
        sewnPieceId: pieceId,
        style: finish?.button,
        color: finish?.color ? Number.parseInt(finish.color.slice(1), 16) : undefined,
        look: finish
          ? {
              material: finish.material,
              sewing: finish.sewing,
              clothPieceId: finish.material === 'cloth' ? pieceId : undefined,
            }
          : undefined,
      },
      surface,
      outer.outward,
    );
    const backing = finish?.underbutton;
    if (!backing) return [head];
    const inner = reachesEye ? orientation(a, button) : outer;
    if (!inner) return [head];
    const inward = new Vector3(...inner.normal).negate();
    return [
      head,
      seatCap(
        {
          id: id + ':underbutton',
          sewnPieceId: pieceId,
          through,
          positionM: sewnPositionM,
          normal: inward.toArray() as Triple,
          tangent: inner.tangent,
          radiusM: backing.diameterMm * 0.0005,
          style: backing.button,
          color: Number.parseInt(backing.color.slice(1), 16),
          look: { material: 'matt-resin' },
        },
        surface,
        inner.outward?.clone().negate() ?? inward,
      ),
    ];
  });
}
