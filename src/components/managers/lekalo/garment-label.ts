import { z } from 'zod';
import { finishMaterialSchema } from './finish-material';
import {
  garmentLabelKindNames,
  kindLabel,
  labelDefaults,
} from 'components/managers/tech-card/components/tech-card-options';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';

export const labelKinds = [
  'Main label',
  'Size label',
  'Care label',
  'Hang tag',
  'Woven patch',
  'Flag label',
  'Neck tape',
  'Hanger loop',
] as const;
export type LabelKind = (typeof labelKinds)[number];
export const labelStitches = ['Two ends', 'All around', 'Top only', 'Thread loop'] as const;
export const garmentLabelSchema = z.object({
  article: finishMaterialSchema.optional(),
  kind: z.enum(labelKinds),
  words: z.string().max(60),
  widthMm: z.number().min(4).max(200),
  heightMm: z.number().min(4).max(200),
  turn: z.number().min(-360).max(360),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  stitch: z.enum(labelStitches),
});
export type GarmentLabel = z.infer<typeof garmentLabelSchema>;
const labelSizeAndText: Record<LabelKind, readonly [number, number, string]> = {
  'Main label': [50, 20, 'Brand'],
  'Size label': [14, 14, ''],
  'Care label': [28, 55, 'Care instructions'],
  'Hang tag': [35, 65, 'Brand'],
  'Woven patch': [46, 36, 'Brand'],
  'Flag label': [14, 18, 'Brand'],
  'Hanger loop': [36, 9, ''],
  'Neck tape': [50, 10, ''],
};

export const workbenchLabelKinds: Record<LabelKind, string> = {
  'Main label': 'brand',
  'Size label': 'size',
  'Care label': 'composition',
  'Hang tag': 'hangtag',
  'Woven patch': 'patch',
  'Flag label': 'flag',
  'Hanger loop': 'hanger_loop',
  'Neck tape': 'neck_tape',
};

export function garmentLabelKindName(kind: LabelKind) {
  const name = kindLabel(garmentLabelKindNames, workbenchLabelKinds[kind]);
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const stitchAttachments: Record<GarmentLabel['stitch'], string> = {
  'Two ends': 'sewn 2 sides',
  'All around': 'sewn 4 sides',
  'Top only': 'sewn 1 edge',
  'Thread loop': 'hung',
};

export function labelDesignShape(label: GarmentLabel) {
  return {
    kind: workbenchLabelKinds[label.kind],
    widthMm: label.widthMm,
    heightMm: label.heightMm,
    attachment: stitchAttachments[label.stitch],
    foldAxis: label.stitch === 'Two ends' ? 'width' : undefined,
  };
}

export function labelPreset(kind: LabelKind, size = 'M'): GarmentLabel {
  const [widthMm, heightMm, words] = labelSizeAndText[kind];
  const attachment = labelDefaults[workbenchLabelKinds[kind]]?.attachment;
  const stitch =
    labelStitches.find((option) => stitchAttachments[option] === attachment) ?? 'Top only';
  return {
    kind,
    widthMm,
    heightMm,
    words: kind === 'Size label' ? size : words,
    stitch,
    turn: 0,
    color: kind === 'Woven patch' ? '#bcb09d' : '#eee5d9',
  };
}

export function labelCorners(label: GarmentLabel, at: ShirtPoint) {
  const angle = (label.turn * Math.PI) / 180;
  const c = Math.cos(angle),
    s = Math.sin(angle),
    w = label.widthMm / 2,
    h = label.heightMm / 2;
  return (
    [
      [-w, -h],
      [w, -h],
      [w, h],
      [-w, h],
    ] as const
  ).map(([x, y]) => ({
    x: at.x + x * c - y * s,
    y: at.y + x * s + y * c,
  }));
}
export function fitsLabel(
  fixture: ShirtFixture,
  pieceId: string,
  label: GarmentLabel,
  at: ShirtPoint,
) {
  const piece = fixture.pieces.find((piece) => piece.pieceId === pieceId);
  if (!piece) return false;
  const ring = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  const corners = labelCorners(label, at);
  const stations = [
    at,
    ...corners,
    ...corners.map((a, i) => {
      const b = corners[(i + 1) % corners.length]!;
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }),
  ];
  const holes = piece.contours
    .slice(1)
    .filter(({ closed }) => closed)
    .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm));
  return (label.kind === 'Hang tag' ? [at] : stations).every(
    (point) => inside(point, ring) && holes.every((hole) => !inside(point, hole)),
  );
}
