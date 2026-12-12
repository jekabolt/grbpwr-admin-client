import type { MeasurementSurfaceClothButtonV1 } from 'components/managers/lekalo/vendor/components/shared/measurement-watertight-surface-v1-stage';
import { fashionCraftAttachment, type FashionCraftAttachment } from './fashioncraft-attachment';
import type { FashionCraftInput } from './fashioncraft-input';
import type { ShirtFixture } from './fixture';
import { type FastenerFinish } from './button-finishing';
import { canonicalPlacketMarks, fastenerPoint, replacesCanonicalPlacket } from './fasteners';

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
  initiallyOpen?: boolean;
  finish?: FastenerFinish;
}>;

/** Attach saved fasteners and the six placket pairs on the original DXF. */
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
        a: buttonAnchor(input, a.pieceId, [button.x * 0.001, button.y * 0.001]),
        b: buttonAnchor(input, b.pieceId, [eye.x * 0.001, eye.y * 0.001]),
        radiusM: diameterMm * 0.0005,
      };
    },
  );
  if ((!fixture.canonicalShirt && !fixture.gradedShirt) || replacesCanonicalPlacket(fixture.authoredFasteners ?? []))
    return authored;
  const right = canonicalPlacketMarks(fixture, 'FP_R');
  const left = canonicalPlacketMarks(fixture, 'FP_L');
  if (!right.length && !left.length) return authored;
  if (right.length !== 6 || left.length !== right.length)
    throw new Error('The original placket button marks do not form six pairs.');
  const canonical = right.map(({ at, sizeMm }, index) => {
    const other = left[index]!;
    if (fixture.canonicalShirt && Math.abs(at.y - other.at.y) > 0.2)
      throw new Error('The corresponding placket button marks are misaligned.');
    return {
      id: `placket-button-${index + 1}`,
      a: fashionCraftAttachment(input, 'FP_R', [at.x * 0.001, at.y * 0.001]),
      b: fashionCraftAttachment(input, 'FP_L', [other.at.x * 0.001, other.at.y * 0.001]),
      radiusM: sizeMm! * 0.0005,
    };
  });
  return [...canonical.filter(({ id }) => !authored.some((item) => item.id === id)), ...authored];
}

/** A closed button head comes through the eye in the left placket. */
export function fashionCraftButtonMarkers(
  buttons: readonly Button[],
  indexed: Float32Array,
  closed: ReadonlySet<string>,
): readonly MeasurementSurfaceClothButtonV1[] {
  function position({ vertices, weights }: Anchor): Triple {
    const [ia, ib, ic] = vertices.map((index) => index * 3);
    const at = (axis: number) =>
      indexed[ia + axis]! * weights[0] +
      indexed[ib + axis]! * weights[1] +
      indexed[ic + axis]! * weights[2];
    return [at(0), at(1), at(2)];
  }

  function orientation(anchor: ButtonAnchor) {
    const { vertices, axis } = anchor;
    const [ia, ib, ic] = vertices.map((index) => index * 3);
    const x1 = indexed[ib]! - indexed[ia]!;
    const y1 = indexed[ib + 1]! - indexed[ia + 1]!;
    const z1 = indexed[ib + 2]! - indexed[ia + 2]!;
    const x2 = indexed[ic]! - indexed[ia]!;
    const y2 = indexed[ic + 1]! - indexed[ia + 1]!;
    const z2 = indexed[ic + 2]! - indexed[ia + 2]!;
    const normal = [y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2] as const;
    const length = Math.hypot(...normal);
    if (length <= 1e-12) return undefined;
    return {
      normal: [normal[0] / length, normal[1] / length, normal[2] / length] as const,
      tangent:
        axis &&
        ([
          x1 * axis[0] + x2 * axis[1],
          y1 * axis[0] + y2 * axis[1],
          z1 * axis[0] + z2 * axis[1],
        ] as const),
    };
  }

  return buttons.flatMap(({ id, a, b, radiusM, finish, pieceId }) => {
    const button = position(a);
    const eye = position(b);
    const reachesEye =
      closed.has(id) &&
      Math.hypot(button[0] - eye[0], button[1] - eye[1], button[2] - eye[2]) <= 2 * radiusM;
    const outer = orientation(reachesEye ? b : a);
    if (!outer) return [];
    const backing = finish?.underbutton;
    const inner = backing && (reachesEye ? orientation(a) : outer);
    return [
      {
        positionM: reachesEye ? eye : button,
        ...outer,
        id,
        radiusM,
        style: finish?.button,
        color: finish?.color ? Number.parseInt(finish.color.slice(1), 16) : undefined,
        look:
          finish?.material || finish?.sewing
            ? {
                material: finish.material,
                sewing: finish.sewing,
                clothPieceId: finish.material === 'cloth' ? pieceId : undefined,
              }
            : undefined,
      },
      ...(backing && inner
        ? [
            {
              id: id + ':underbutton',
              positionM: button,
              normal: [-inner.normal[0], -inner.normal[1], -inner.normal[2]] as const,
              tangent: inner.tangent,
              radiusM: backing.diameterMm * 0.0005,
              style: backing.button,
              color: Number.parseInt(backing.color.slice(1), 16),
              look: { material: 'matt-resin' as const },
            },
          ]
        : []),
    ];
  });
}
