import { Clipper, FillRule, Path64, Point64 } from 'clipper2-js';
import { z } from 'zod';
import { finishMaterialSchema } from './finish-material';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { stripBandPolygons } from 'lib/fusing-dxf/edge-runs';
import { OFFSET_SCALE } from 'lib/pattern-import/semantics/offset';
import { signedArea } from 'lib/pattern-import/write/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { previewShirtSeamSpan } from './sewing';
import { zipPointAt } from './zipper';

export const tapeCatalog = [
  'Stay tape',
  'Twill tape',
  'Clear elastic',
  'Lace',
  'Ribbon',
  'Ric-rac',
  'Fringe',
  'Bias binding',
  'Piping cord',
  'Elastic',
  'Drawcord',
  'Hook-and-loop tape',
  'Single-fold bias tape',
  'Double-fold bias tape',
  'Fold-over elastic',
  'Casing',
  'Hanger loop',
] as const;
export type TapeKind = (typeof tapeCatalog)[number];
export const fuseWeights = ['Light', 'Medium', 'Heavy'] as const;
export type FuseWeight = (typeof fuseWeights)[number];
export const fuseArticles: Record<FuseWeight, string> = {
  Light: 'Fusible tricot',
  Medium: 'Woven fusible',
  Heavy: 'Nonwoven fusible',
};
const forms = ['Interfacing band', 'Tape', 'Boning'] as const;
const hex = z.string().regex(/^#[0-9a-f]{6}$/i);
const edge = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  trim: z.tuple([z.number(), z.number()]).optional(),
});
export const reinforcementSchema = z.object({
  article: finishMaterialSchema.optional(),
  kind: z.enum(forms),
  widthMm: z.number().min(2).max(100),
  weight: z.enum(fuseWeights).optional(),
  tape: z.enum(tapeCatalog).optional(),
  color: hex,
  edge: edge.optional(),
});
export type Reinforcement = z.infer<typeof reinforcementSchema>;
export const hasExteriorTrim = ({ tape }: Reinforcement) => tape === 'Lace' || tape === 'Fringe';
export const reinforcementLabel = (spec: Reinforcement) => spec.tape ?? spec.kind;
export const reinforcementGain = (spec: Reinforcement) =>
  spec.kind === 'Boning'
    ? 22
    : spec.kind === 'Interfacing band'
      ? { Light: 1.8, Medium: 3, Heavy: 5 }[spec.weight ?? 'Medium']
      : ['Stay tape', 'Twill tape', 'Piping cord', 'Casing'].includes(spec.tape ?? '')
        ? 4
        : 1;

type EdgeRef = { index: number; ratio: number };
type Piece = ShirtFixture['pieces'][number];

export function reinforcementArc(
  piece: Piece,
  first: EdgeRef,
  last: EdgeRef,
): NonNullable<Reinforcement['edge']> {
  const rim = piece.contours[0].vertices;
  const arcAt = ({ index, ratio }: EdgeRef) => {
    const start = rim[index]!.normalizedArc;
    return start + ((rim[index + 1]?.normalizedArc ?? 1) - start) * ratio;
  };
  if ((arcAt(last) - arcAt(first) + 1) % 1 > 0.5) [first, last] = [last, first];
  const end = (last.index + 1) % rim.length;
  const startArc = rim[first.index]!.normalizedArc;
  const endArc = rim[end]!.normalizedArc + (end <= first.index ? 1 : 0);
  const a = arcAt(first),
    b = arcAt(last);
  const firstTrim = (a - startArc) / (endArc - startArc);
  const lastTrim = (endArc - (b < a ? b + 1 : b)) / (endArc - startArc);
  if (!Number.isFinite(firstTrim + lastTrim) || firstTrim + lastTrim >= 0.999)
    throw new Error('Drag along a longer section of the same outline.');
  return {
    from: rim[first.index]!.vertexId,
    to: rim[end]!.vertexId,
    trim: [Math.max(0, firstTrim), Math.max(0, lastTrim)],
  };
}

export function reinforcementPath(
  fixture: ShirtFixture,
  pieceId: string,
  selected: NonNullable<Reinforcement['edge']>,
) {
  const ring = fixture.pieces.find((piece) => piece.pieceId === pieceId)?.contours[0].vertices;
  if (!ring) return [];
  const from = ring.findIndex(({ vertexId }) => vertexId === selected.from);
  const to = ring.findIndex(({ vertexId }) => vertexId === selected.to);
  return (
    previewShirtSeamSpan(fixture, { ...selected, pieceId, crossesOrigin: from > to }, 'sewing')
      ?.samples ?? []
  );
}

function polygon(points: readonly ShirtPoint[]) {
  const path = new Path64();
  const ordered = signedArea(points) >= 0 ? points : [...points].reverse();
  ordered.forEach(({ x, y }) =>
    path.push(new Point64(Math.round(x * OFFSET_SCALE), Math.round(y * OFFSET_SCALE))),
  );
  return path;
}

export function reinforcementShape(
  fixture: ShirtFixture,
  pieceId: string,
  spec: Reinforcement,
  path: readonly ShirtPoint[],
) {
  const piece = fixture.pieces.find((item) => item.pieceId === pieceId);
  if (!piece || path.length < 2) throw new Error('Choose a longer path on one piece.');
  const rim = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const direction = signedArea(rim) >= 0 ? 1 : -1;
  const onEdge = Boolean(spec.edge);
  const exterior = hasExteriorTrim(spec);
  const low = onEdge ? (exterior ? -spec.widthMm : 0) : -spec.widthMm / 2;
  const high = onEdge ? (exterior ? 1 : spec.widthMm) : spec.widthMm / 2;
  const strips = stripBandPolygons(path, low, high, onEdge ? direction : 1);
  const shape = Clipper.Union(strips.map(polygon), [], FillRule.NonZero);
  const contours = (exterior ? shape : Clipper.Intersect(shape, [polygon(rim)], FillRule.NonZero))
    .map((item) =>
      item.map(({ x, y }) => ({ x: Number(x) / OFFSET_SCALE, y: Number(y) / OFFSET_SCALE })),
    )
    .filter((ring) => Math.abs(signedArea(ring)) > 1);
  if (contours.length !== 1) throw new Error('Use a smaller width or keep the path on one piece.');
  if (
    !onEdge &&
    (!path.every((point) => inside(point, rim)) ||
      !strips.flat().every((point) => inside(point, rim)))
  )
    throw new Error('Keep the entire channel inside the piece.');
  return contours[0]!;
}

export function reinforcementCenterline(
  spec: Reinforcement,
  path: readonly ShirtPoint[],
  rim: readonly ShirtPoint[],
) {
  if (!spec.edge) return path;
  const sign = Math.sign(signedArea(rim));
  const size = path
    .slice(1)
    .reduce((sum, p, index) => sum + Math.hypot(p.x - path[index]!.x, p.y - path[index]!.y), 0);
  if (size < 2) return [];
  const stations = Math.max(2, Math.ceil(size / 9));
  return Array.from({ length: stations + 1 }, (_, index) => {
    const t = index / stations,
      a = zipPointAt(path, t);
    const before = zipPointAt(path, Math.max(0, t - 0.5 / stations));
    const after = zipPointAt(path, Math.min(1, t + 0.5 / stations));
    const dx = after.x - before.x,
      dy = after.y - before.y;
    const length = Math.hypot(dx, dy);
    const inward = Math.min(3, spec.widthMm / 2) * sign;
    return length < 1e-8 ? a : { x: a.x - (dy / length) * inward, y: a.y + (dx / length) * inward };
  }).filter((point) => inside(point, rim));
}
