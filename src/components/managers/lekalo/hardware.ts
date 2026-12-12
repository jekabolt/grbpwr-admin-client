import { z } from 'zod';
import { finishMaterialSchema } from './finish-material';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import { distanceToPolyline } from 'lib/grade-map/geom';
import { signedArea } from 'lib/pattern-import/write/geom';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { previewShirtSeamSpan, shirtGeneratedCut, shirtStitchingContour } from './sewing';
import { zipPointAt } from './zipper';

const hardwareTypes = [
  'Sew-on snap',
  'Snap',
  'Magnetic snap',
  'Hook and eye',
  'Trouser hook',
  'Rivet',
  'Eyelet',
  'Cord stop',
  'Aglet',
  'Hook-and-loop tape',
  'D-ring',
  'Slider',
  'Buckle',
] as const;
export type HardwareKind = (typeof hardwareTypes)[number];
export const hardwareCatalog: Readonly<Record<HardwareKind, readonly number[]>> = {
  'Sew-on snap': [7, 10, 13],
  Snap: [10, 13, 15],
  'Magnetic snap': [14],
  'Hook and eye': [8.2, 10, 12, 15],
  'Trouser hook': [13],
  Rivet: [8],
  Eyelet: [3, 4, 5, 6, 8],
  'Cord stop': [15],
  Aglet: [18],
  'Hook-and-loop tape': [20, 25, 50],
  'D-ring': [12, 20, 25],
  Slider: [20, 25],
  Buckle: [20, 25],
};
export const hardwareMaterials = {
  'Polished metal': '#aaa9a5',
  'Brushed metal': '#928d82',
  'Antique brass': '#917042',
  'Matt resin': '#474c50',
  'Glossy resin': '#26252e',
  Horn: '#654839',
  Shell: '#c0ae94',
  'Corozo nut': '#403730',
  Wood: '#966a4d',
  'Covered in the cloth': '#d1bda3',
};
export const hardwareSchema = z.object({
  article: finishMaterialSchema.optional(),
  kind: z.enum(hardwareTypes),
  sizeMm: z.number().min(2).max(100),
  angle: z.number().min(-360).max(360),
  material: z.enum(Object.keys(hardwareMaterials) as [keyof typeof hardwareMaterials]),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
});
export type Hardware = z.infer<typeof hardwareSchema>;
export const defaultHardware: Hardware = {
  kind: 'Snap',
  sizeMm: 13,
  angle: 0,
  material: 'Polished metal',
  color: hardwareMaterials['Polished metal'],
};
const lacingEdge = z.object({
  pieceId: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  reverse: z.boolean(),
});
export type LacingEdge = z.infer<typeof lacingEdge>;
export const lacingSettingsSchema = z.object({
  article: finishMaterialSchema.optional(),
  eyeletArticle: finishMaterialSchema.optional(),
  count: z.number().int().min(4).max(30),
  gapMm: z.number().min(1).max(100),
  style: z.enum(['Criss-cross', 'Ladder']),
  diameterMm: z.number().min(2).max(12),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
});
export const lacingSchema = lacingSettingsSchema.extend({ a: lacingEdge, b: lacingEdge });
export type Lacing = z.infer<typeof lacingSchema>;
export type LacingSettings = z.infer<typeof lacingSettingsSchema>;
export const defaultLacing: LacingSettings = {
  count: 8,
  gapMm: 15,
  style: 'Criss-cross',
  diameterMm: 5,
  color: '#3d3027',
};
export const hardwareIsTape = ({ kind }: Hardware) =>
  kind === 'Hook-and-loop tape' || kind === 'Aglet';
export function hardwareFootprint(settings: Hardware, center: ShirtPoint) {
  const size = settings.sizeMm / 2;
  const rectangular =
    hardwareIsTape(settings) ||
    ['Buckle', 'Slider', 'D-ring', 'Hook and eye', 'Trouser hook'].includes(settings.kind);
  const local = rectangular
    ? [
        [-size, -size * 0.38],
        [size, -size * 0.38],
        [size, size * 0.38],
        [-size, size * 0.38],
      ]
    : Array.from({ length: 16 }, (_, index) => [
        size * Math.cos((index * Math.PI) / 8),
        size * Math.sin((index * Math.PI) / 8),
      ]);
  const turn = (settings.angle * Math.PI) / 180;
  const c = Math.cos(turn),
    s = Math.sin(turn);
  return local.map(([x, y]) => ({ x: center.x + x! * c - y! * s, y: center.y + x! * s + y! * c }));
}
export function seatHardware(
  fixture: ShirtFixture,
  pieceId: string,
  point: ShirtPoint,
  settings: Hardware,
) {
  const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId);
  if (!piece) return;
  const allowance = shirtStitchingContour(fixture, pieceId);
  const outline = allowance ?? piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const holes = piece.contours
    .slice(1)
    .filter(({ closed }) => closed)
    .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm));
  const usable = (at: ShirtPoint) =>
    hardwareFootprint(settings, at).every(
      (p) => inside(p, outline) && holes.every((hole) => !inside(p, hole)),
    );
  if (usable(point)) return point;
  const step = Math.max(0.5, Math.min(2, settings.sizeMm / 4));
  for (let radius = step; radius <= Math.min(28, settings.sizeMm * 0.8 + 4); radius += step) {
    for (let direction = 0; direction < 12; direction++) {
      const turn = (direction * Math.PI) / 6;
      const at = { x: point.x + radius * Math.cos(turn), y: point.y + radius * Math.sin(turn) };
      if (usable(at)) return at;
    }
  }
}

export function laceEdgeStations(
  fixture: ShirtFixture,
  edge: LacingEdge,
  settings: LacingSettings,
) {
  const piece = fixture.pieces.find(({ pieceId }) => pieceId === edge.pieceId);
  const ring = piece?.contours[0].vertices;
  const from = ring?.findIndex(({ vertexId }) => vertexId === edge.from) ?? -1;
  const to = ring?.findIndex(({ vertexId }) => vertexId === edge.to) ?? -1;
  const span = previewShirtSeamSpan(fixture, { ...edge, crossesOrigin: from > to }, 'sewing');
  if (!piece || !span) throw new Error('A lacing edge is missing.');
  const inset = Math.max(settings.diameterMm, 4);
  const margin = Math.max(inset * 1.5, 8);
  const step = (span.lengthMm - margin * 2) / (settings.count - 1);
  if (step < 10)
    throw new Error(
      'The edge is too short for this many eyelets. Allow at least 10 mm between eyelets.',
    );
  const outline = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const sign = Math.sign(signedArea(outline));
  return Array.from({ length: settings.count }, (_, index) => {
    const length = margin + (edge.reverse ? settings.count - 1 - index : index) * step;
    const at = zipPointAt(span.samples, length / span.lengthMm);
    const before = zipPointAt(span.samples, (length - 1) / span.lengthMm);
    const after = zipPointAt(span.samples, (length + 1) / span.lengthMm);
    const dx = after.x - before.x,
      dy = after.y - before.y;
    const normal = Math.hypot(dx, dy);
    const point =
      normal > 0
        ? { x: at.x - ((sign * dy) / normal) * inset, y: at.y + ((sign * dx) / normal) * inset }
        : at;
    if (
      !inside(point, outline) ||
      distanceToPolyline(point, outline, true) < settings.diameterMm / 2
    )
      throw new Error(
        'An eyelet falls outside the cloth. Use a smaller eyelet or choose a smoother edge.',
      );
    return point;
  });
}
export function lacingRoutes(fixture: ShirtFixture, lacing: Lacing) {
  return [
    laceEdgeStations(fixture, lacing.a, lacing),
    laceEdgeStations(fixture, lacing.b, lacing),
  ] as const;
}
export function lacingRowMeasurements(
  fixture: ShirtFixture,
  lacing: Lacing,
  cuts?: ReadonlyMap<string, readonly ShirtPoint[]>,
) {
  const routes = lacingRoutes(fixture, lacing);
  return ([lacing.a, lacing.b] as const).map(({ pieceId }, side) => {
    const row = routes[side]!;
    const outline = cuts?.get(pieceId) ?? fixture.authoredDartCuts?.get(pieceId) ??
      fixture.finishingCuts?.get(pieceId) ?? shirtGeneratedCut(fixture, pieceId) ??
      fixture.pieces.find((piece) => piece.pieceId === pieceId)!.contours[0].vertices.map(({ pointMm }) => pointMm);
    const clearanceMm = Math.min(...row.map((center) =>
      (inside(center, outline) ? 1 : -1) * distanceToPolyline(center, outline, true) - lacing.diameterMm / 2));
    if (clearanceMm < 0) throw new Error('An eyelet reaches beyond the cut edge. Choose a smaller diameter.');
    const intervals = row.slice(1).map((point, index) =>
      Math.hypot(point.x - row[index]!.x, point.y - row[index]!.y));
    return { pieceId, clearanceMm, minimumPitchMm: Math.min(...intervals), maximumPitchMm: Math.max(...intervals) };
  });
}
export function lacingRungs(lacing: LacingSettings) {
  return Array.from({ length: lacing.count }, (_, index) => {
    if (lacing.style === 'Ladder') return [[index, index] as const];
    return index < lacing.count - 1
      ? [[index, index + 1] as const, [index + 1, index] as const]
      : [];
  }).flat();
}
