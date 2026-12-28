import { v4 as uuidv4 } from 'uuid';
import { z } from 'zod';
import { finishMaterialSchema } from './finish-material';
import { inside } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/sheet-viewport';
import type { ShirtFixture, ShirtPoint } from './fixture';
import type { FashionCraftInput } from './fashioncraft-input';
import { toPieceFraction, type PatternMark } from './pattern-marks';

export const stitchTechniques = [
  'Topstitch',
  'Edgestitch',
  'Understitch',
  'Stitch line',
  'Bartack',
  'Quilting',
] as const;
export type StitchTechnique = (typeof stitchTechniques)[number];

export const finishingThreadTex = [
  { value: '18', label: 'Extra fine (Tex 18)' },
  { value: '24', label: 'Fine (Tex 24)' },
  { value: '27', label: 'All-purpose (Tex 27)' },
  { value: '40', label: 'Medium (Tex 40)' },
  { value: '60', label: 'Topstitching (Tex 60)' },
  { value: '70', label: 'Strong topstitching (Tex 70)' },
  { value: '80', label: 'Heavy topstitching (Tex 80)' },
  { value: '105', label: 'Jeans topstitching (Tex 105)' },
  { value: '135', label: 'Saddle stitching (Tex 135)' },
];
export const stitchStyles = [
  'Lockstitch',
  'Zigzag lockstitch',
  'Chainstitch',
  'Coverstitch, 2 needles',
  'Coverstitch, 3 needles',
  'Top coverstitch, 2 needles',
  'Top coverstitch, 3 needles',
  'Chainstitch, single thread',
  'Flatlock',
  'Hand backstitch',
  'Edgestitch',
  'Topstitch 6 mm',
  'Twin needle 3 mm',
  'Twin needle 6 mm',
  'Triple needle',
  'Understitch',
  'Stay-stitch',
  'Saddle stitch',
  'Pick stitch',
  'Denim twin',
  'Jeans triple',
  'Contrast topstitch',
] as const;
export const quiltPatterns = ['Channels', 'Diamond', 'Box'] as const;
export const quiltSchema = z.object({
  pattern: z.enum(quiltPatterns),
  spacingMm: z.number().min(20).max(150),
  paddingMm: z.number().min(2).max(30),
});
export type QuiltSettings = z.infer<typeof quiltSchema>;

export const stitchFinishSchema = z.object({
  article: finishMaterialSchema.optional(),
  technique: z.enum(stitchTechniques),
  style: z.enum(stitchStyles),
  tex: z.number().int().min(18).max(135),
  color: z.string().regex(/^#[0-9a-f]{6}$/i),
  groupId: z.string().min(1).max(200).optional(),
  seamId: z.string().min(1).max(200).optional(),
  quilt: quiltSchema.optional(),
  bartackLength: z.number().min(3).max(50).optional(),
  bartackAngle: z.number().min(-360).max(360).optional(),
});
export type StitchFinish = z.infer<typeof stitchFinishSchema>;

export const stitchDefaults = {
  technique: 'Topstitch',
  style: 'Lockstitch',
  tex: 27,
  color: '#5d5145',
} as const satisfies StitchFinish;
export type StitchSettings = {
  finish: StitchFinish;
  rows: number;
  offsetMm: number;
  spacingMm?: number;
  stitchMm: number;
  bartackLength: number;
  bartackAngle: number;
  quilt: QuiltSettings;
};
export const initialStitchSettings: StitchSettings = {
  finish: stitchDefaults,
  rows: 1,
  offsetMm: 6,
  spacingMm: 6,
  stitchMm: 3,
  bartackLength: 10,
  bartackAngle: 0,
  quilt: { pattern: 'Channels', spacingMm: 50, paddingMm: 5 },
};
export const minStitchOffsetMm = 0.5;
export const maxStitchOffsetMm = 130;
export const maxStitchRows = maxStitchOffsetMm / minStitchOffsetMm;

export function stitchRowOffset(settings: StitchSettings, row: number) {
  return Number((settings.offsetMm + row * (settings.spacingMm ?? settings.offsetMm)).toFixed(3));
}

export function stitchRowsTooWide(settings: StitchSettings) {
  return stitchRowOffset(settings, settings.rows - 1) > maxStitchOffsetMm;
}

export const stitchRowsWidthError =
  'Reduce the row count or spacing so the last row is within 130 mm of the edge.';

export function edgeStitchRuns(marks: readonly PatternMark[]) {
  const runs = new Map<string, PatternMark[]>();
  for (const mark of marks) {
    const key = JSON.stringify([mark.pieceId, mark.edges, mark.seamTrim, mark.stitchOn]);
    const run = runs.get(key) ?? [];
    run.push(mark);
    runs.set(key, run);
  }
  return [...runs.values()].map((run) => run.sort((a, b) => (a.offsetMm ?? 3) - (b.offsetMm ?? 3)));
}

export function stitchRowSettings(run: readonly PatternMark[]) {
  const offsetMm = run[0]?.offsetMm ?? 3;
  const secondOffset = run[1]?.offsetMm;
  return {
    rows: run.length,
    offsetMm,
    spacingMm: secondOffset !== undefined ? Number((secondOffset - offsetMm).toFixed(3)) : offsetMm,
  };
}

export function resizeEdgeStitchRows(
  marks: readonly PatternMark[],
  settings: StitchSettings,
  selectedId?: string,
) {
  const runs = edgeStitchRuns(marks);
  const reference = runs.find((run) => run.some(({ id }) => id === selectedId)) ?? runs[0];
  if (!reference) return [];
  const saved = stitchRowSettings(reference);
  const geometryChanged =
    saved.rows !== settings.rows ||
    saved.offsetMm !== settings.offsetMm ||
    (settings.rows > 1 && saved.spacingMm !== settings.spacingMm);
  if (!geometryChanged) return [...marks];
  return runs.flatMap((run) =>
    Array.from({ length: settings.rows }, (_, index) => {
      const row = run[index];
      return {
        ...(row ?? run[0]!),
        id: row?.id ?? uuidv4(),
        offsetMm: stitchRowOffset(settings, index),
      };
    }),
  );
}

type Piece = ShirtFixture['pieces'][number];

export function newStitchLine(
  piece: Piece,
  points: readonly ShirtPoint[],
  finish: StitchFinish,
  stitchMm: number,
): PatternMark {
  return {
    id: uuidv4(),
    mode: 'line',
    pieceId: piece.pieceId,
    points: points.map((point) => toPieceFraction(piece, point)),
    stitchMm,
    stitchFinish: finish,
  };
}

export function bartackPath(center: ShirtPoint, length: number, degrees: number) {
  const phi = (degrees * Math.PI) / 180;
  const dx = Math.cos(phi),
    dy = Math.sin(phi);
  const points = Math.max(4, Math.ceil(length * 2));
  return Array.from({ length: points + 1 }, (_, index) => {
    const run = (index / points - 0.5) * length;
    const side = index % 2 ? 0.6 : -0.6;
    return { x: center.x + run * dx - side * dy, y: center.y + run * dy + side * dx };
  });
}

export function quiltPaths(fixture: ShirtFixture, piece: Piece, settings: QuiltSettings) {
  const { pattern, spacingMm } = quiltSchema.parse(settings);
  const rings = [
    piece.contours[0].vertices.map(({ pointMm }) => pointMm),
    ...(fixture.tableProjection.pieces
      .find(({ pieceId }) => pieceId === piece.pieceId)
      ?.contours.filter(({ role }) => role === 'hole')
      .map(({ vertices }) => vertices.map(({ pointMm }) => pointMm)) ?? []),
  ];
  const outer = rings[0]!;
  const base = ((piece.grainDegrees ?? 90) * Math.PI) / 180;
  const angles =
    pattern === 'Diamond'
      ? [base - Math.PI / 4, base + Math.PI / 4]
      : pattern === 'Box'
        ? [base, base + Math.PI / 2]
        : [base];
  const paths: ShirtPoint[][] = [];
  for (const angle of angles) {
    const a = Math.cos(angle),
      b = Math.sin(angle);
    const u = (point: ShirtPoint) => point.x * a + point.y * b;
    const v = (point: ShirtPoint) => point.y * a - point.x * b;
    const point = (s: number, t: number) => ({ x: s * a - t * b, y: s * b + t * a });
    const limits = outer.map(v);
    const low = Math.min(...limits),
      high = Math.max(...limits);
    for (let t = low + spacingMm / 2; t < high; t += spacingMm) {
      const crossings = rings
        .flatMap((ring) =>
          ring.flatMap((from, i) => {
            const to = ring[(i + 1) % ring.length]!;
            const p = v(from),
              q = v(to);
            return p > t !== q > t ? [u(from) + ((u(to) - u(from)) * (t - p)) / (q - p)] : [];
          }),
        )
        .sort((x, y) => x - y);
      for (let index = 1; index < crossings.length; index += 2) {
        const from = crossings[index - 1]! + 0.8,
          to = crossings[index]! - 0.8;
        if (to - from >= 2) paths.push([point(from, t), point(to, t)]);
        if (paths.length > 120) throw new Error('Use wider spacing for this piece.');
      }
    }
  }
  if (!paths.length) throw new Error('Use smaller spacing so a stitch can cross this piece.');
  return paths;
}

export function safeBartack(
  piece: Piece,
  point: ShirtPoint,
  length: number,
  angle: number,
  finish: StitchFinish,
) {
  const line = bartackPath(point, length, (piece.grainDegrees ?? 90) - 90 + angle);
  const outline = piece.contours[0].vertices.map(({ pointMm }) => pointMm);
  if (!line.every((p) => inside(p, outline))) throw new Error('Keep the bartack inside the piece.');
  return newStitchLine(piece, line, { ...finish, bartackLength: length, bartackAngle: angle }, 1);
}

export function prepareQuiltRelief(fixture: ShirtFixture, input: FashionCraftInput) {
  const designs = new Map<string, { settings: QuiltSettings; paths: (readonly ShirtPoint[])[] }>();
  for (const { pieceId, points, finish } of fixture.authoredTopstitches ?? []) {
    if (!finish?.quilt) continue;
    const design = designs.get(pieceId) ?? { settings: finish.quilt, paths: [] };
    design.paths.push(points);
    designs.set(pieceId, design);
  }
  if (!designs.size) return;
  const reliefM = new Float32Array(input.vertices.length);
  const paddingMm: Record<string, number> = {};
  for (const panel of input.panels) {
    const design = designs.get(panel.sourcePieceId ?? panel.id);
    if (!design) continue;
    const { spacingMm, paddingMm: thickness } = design.settings;
    paddingMm[panel.id] = thickness;
    for (let i = panel.vertexStart; i < panel.vertexStart + panel.vertexCount; i++) {
      const [x, y] = input.vertices[i]!.flat;
      let gap = spacingMm / 2;
      for (const path of design.paths) {
        const a = path[0]!,
          b = path.at(-1)!;
        const dx = b.x - a.x,
          dy = b.y - a.y;
        const length2 = dx * dx + dy * dy;
        if (!length2) continue;
        const t = Math.max(
          0,
          Math.min(1, ((1000 * x - a.x) * dx + (1000 * y - a.y) * dy) / length2),
        );
        gap = Math.min(gap, Math.hypot(1000 * x - a.x - t * dx, 1000 * y - a.y - t * dy));
      }
      reliefM[i] = thickness * 0.0007 * Math.sin((Math.PI * gap) / spacingMm);
    }
  }
  return { reliefM, paddingMm };
}
