import { z } from 'zod';
import {
  buttonMaterialCatalog,
  buttonSewingNames,
  resolveButtonSewing,
  type ButtonMaterial,
} from 'components/managers/lekalo/vendor/lib/cloth/material/button-look-v1';
import { signedArea } from 'lib/pattern-import/write/geom';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import { toPieceFraction } from './pattern-marks';

export const buttonCatalog = [
  ['two-hole', '2-hole button'],
  ['three-hole', '3-hole button'],
  ['four-hole', '4-hole button'],
  ['shank', 'Shank button'],
  ['toggle', 'Toggle'],
  ['jeans', 'Jeans tack button'],
  ['covered', 'Covered button'],
  ['frog', 'Frog knot'],
  ['stud', 'Stud button'],
] as const;
export const buttonholeCatalog = [
  ['straight', 'Straight buttonhole'],
  ['keyhole', 'Keyhole buttonhole'],
  ['round-end', 'Round-end buttonhole'],
  ['bound', 'Bound buttonhole'],
] as const;
export const buttonArticleSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  code: z.string().optional(),
});
export type ButtonArticle = z.infer<typeof buttonArticleSchema>;

const underbuttonSchema = z.object({
  diameterMm: z.number().min(3).max(60),
  button: z.enum(['two-hole', 'three-hole', 'four-hole']),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  article: buttonArticleSchema.optional(),
});
export const defaultUnderbutton = {
  diameterMm: 8,
  button: 'two-hole',
  color: '#b7b2aa',
} as const;

export function buttonArticleLabel({ code, name }: ButtonArticle) {
  return [code, name].filter(Boolean).join(' · ');
}

export function underbuttonLabel(underbutton: z.infer<typeof underbuttonSchema>) {
  return ['Underbutton', underbutton.article && buttonArticleLabel(underbutton.article)]
    .filter(Boolean)
    .join(' · ');
}

export const fastenerFinishSchema = z.object({
  button: z.enum([
    'two-hole',
    'three-hole',
    'four-hole',
    'shank',
    'toggle',
    'jeans',
    'covered',
    'frog',
    'stud',
  ]),
  hole: z.enum(['straight', 'keyhole', 'round-end', 'bound']),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  material: z
    .enum(Object.keys(buttonMaterialCatalog) as [ButtonMaterial, ...ButtonMaterial[]])
    .optional(),
  sewing: z.enum(buttonSewingNames).optional(),
  holeLengthMm: z.number().min(1).max(100).optional(),
  article: buttonArticleSchema.optional(),
  underbutton: underbuttonSchema.optional(),
  groupId: z.string().min(1).max(200).optional(),
});
export type FastenerFinish = z.infer<typeof fastenerFinishSchema>;

export function buttonFinishDetails(finish?: FastenerFinish): string[] {
  return [
    !finish?.article && finish?.material && buttonMaterialCatalog[finish.material].label,
    !finish?.article && finish?.material && finish.material !== 'cloth' && finish.color,
    finish?.sewing && resolveButtonSewing(finish.button, finish.sewing),
    finish?.article && buttonArticleLabel(finish.article),
  ].filter((value): value is string => Boolean(value));
}

export const buttonRowSchema = z.object({
  id: z.string().min(1).max(100),
  index: z.number().int().min(0).max(29),
});
export type ButtonRow = z.infer<typeof buttonRowSchema>;

export type ButtonSettings = {
  finish: FastenerFinish;
  diameterMm: number;
  holeAngle: number;
  count: number;
  width: number;
  first: number;
  last: number;
  standOnly: boolean;
  mirror: boolean;
  lockWidth: boolean;
};
const initialDiameterMm = 11.43;
export const initialButtonSettings: ButtonSettings = {
  finish: {
    button: 'four-hole',
    hole: 'straight',
    color: buttonMaterialCatalog['glossy-resin'].color,
    material: 'glossy-resin',
    sewing: 'Cross',
  },
  diameterMm: initialDiameterMm,
  holeAngle: 0,
  count: 5,
  width: initialDiameterMm,
  first: 20,
  last: 25,
  standOnly: false,
  mirror: false,
  lockWidth: true,
};

type Piece = ShirtFixture['pieces'][number];
export function fastenerStation(piece: Piece, point: ShirtPoint) {
  return { pieceId: piece.pieceId, point: toPieceFraction(piece, point) };
}

export function neighboringButtonhole(piece: Piece, point: ShirtPoint, settings: ButtonSettings) {
  const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const theta = (((piece.grainDegrees ?? 90) - 90 + settings.holeAngle) * Math.PI) / 180;
  const dx = Math.cos(theta),
    dy = Math.sin(theta);
  const distance = settings.diameterMm + 5;
  for (const sign of [1, -1]) {
    const hole = { x: point.x + sign * dx * distance, y: point.y + sign * dy * distance };
    const half = ((settings.finish.holeLengthMm ?? settings.diameterMm + 3) + 1) / 2;
    if (
      [-half, 0, half].every((extent) =>
        inside({ x: hole.x + dx * extent, y: hole.y + dy * extent }, ring),
      )
    )
      return hole;
  }
  throw new Error('Leave room for the buttonhole beside the button.');
}

export function railPoints(
  a: ShirtPoint,
  b: ShirtPoint,
  count: number,
  first: number,
  last: number,
) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!Number.isInteger(count) || count < 1 || count > 30 || length - first - last < 5)
    throw new Error('The edge needs room for the first and last buttons.');
  return Array.from({ length: count }, (_, index) => {
    const ratio =
      (count === 1
        ? (length + first - last) / 2
        : first + (index * (length - first - last)) / (count - 1)) / length;
    return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
  });
}

export function projectButtonStand(
  outline: readonly ShirtPoint[],
  indices: readonly number[],
  settings: ButtonSettings,
) {
  const a = outline[indices[0]!]!,
    b = outline[indices.at(-1)!]!;
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  if (!(length >= 10)) throw new Error('Choose a longer straight edge for the button stand.');
  const winding = Math.sign(signedArea(outline));
  const normal = { x: ((b.y - a.y) / length) * winding, y: ((a.x - b.x) / length) * winding };
  if (
    indices.some((index) => {
      const point = outline[index]!;
      return Math.abs((point.x - a.x) * normal.x + (point.y - a.y) * normal.y) > 0.3;
    })
  )
    throw new Error('Use a straight front opening for the button stand.');
  const move = (point: ShirtPoint, mm: number) => ({
    x: point.x + normal.x * mm,
    y: point.y + normal.y * mm,
  });
  const width = settings.lockWidth ? settings.diameterMm : settings.width;
  const selected = new Set(indices);
  const expanded = outline.map((point, index) =>
    selected.has(index) ? move(point, width) : point,
  );
  const line = [a, b] as const;
  const buttons = settings.standOnly
    ? []
    : railPoints(
        settings.mirror ? b : a,
        settings.mirror ? a : b,
        settings.count,
        settings.first,
        settings.last,
      );
  const holeLength = settings.finish.holeLengthMm ?? settings.diameterMm + 3;
  const holes = buttons.map((point) => move(point, Math.min(3, width - 1) - holeLength / 2));
  return {
    expanded,
    line,
    extension: [a, move(a, width), move(b, width), b],
    buttons,
    holes,
  };
}
