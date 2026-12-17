import { z } from 'zod';
import type { ShirtPlacement } from './simulation';

const id = z.string().min(1);
const size = z.number().finite().positive();
const scalar = z.number().finite();
const fraction = scalar.gt(0).lt(1);
const band = z.tuple([scalar, scalar]).refine(([a, b]) => a !== b);
const piece = z.object({ piece: id, together: z.array(id).optional(), liftM: scalar });
const bend = piece.extend({
  kind: z.literal('bend'),
  radiusXM: size,
  radiusZM: scalar,
  centreZM: scalar,
  quarterArcM: size,
  blendY: band,
});
const align = piece.extend({ kind: z.literal('align'), blendY: band, depthM: scalar });
const arc = piece.extend({
  kind: z.literal('arc'),
  radiusXM: size,
  radiusZM: scalar,
  centreZM: scalar,
  radiansPerM: scalar,
  baseZM: scalar,
  depthScale: scalar,
});
const section = z.object({ seam: id, piece: id, label: id });
const path = z.number().int().nonnegative();
const chartPoint = z.tuple([scalar.min(0).max(1), scalar.min(0).max(1)]);
const meshDetail = z.strictObject({
  edgeScale: size.max(1),
  region: z.union([
    z
      .strictObject({ kind: z.literal('rectangle'), from: chartPoint, to: chartPoint })
      .refine(({ from, to }) => from[0] < to[0] && from[1] < to[1]),
    z.strictObject({ kind: z.literal('closures'), axis: z.enum(['x', 'y']), paddingM: size }),
  ]),
  keepClearance: z.boolean().optional(),
});
export type MeshDetail = z.infer<typeof meshDetail>;
export const layoutSchema = z.strictObject({
  meshDetail: z.record(id, meshDetail).optional(),
  buttonRow: z
    .object({ button: id, hole: id })
    .refine((r) => r.button !== r.hole)
    .nullable()
    .optional(),
  labels: z.record(id, id.max(80)).optional(),
  layers: z.record(id, z.number().int()).optional(),
  inspections: z
    .array(
      z.object({
        id,
        label: id,
        stack: z
          .array(id)
          .min(2)
          .refine((ids) => new Set(ids).size === ids.length),
        context: z.array(id).optional(),
        insideHint: z.tuple([scalar, scalar, scalar]).optional(),
      }),
    )
    .refine((rows) => new Set(rows.map((r) => r.id)).size === rows.length)
    .optional(),
  layerReferenceMassKg: size.optional(),
  supports: z.tuple([id, id]).optional(),
  closeAfter: z.number().int().positive().optional(),
  steps: z.array(z.discriminatedUnion('kind', [bend, align, arc])),
  arms: z.array(z.object({ piece: id, side: z.enum(['left', 'right']), front: id })),
  stage: z
    .object({
      seam: id,
      linked: z.array(id).optional(),
      first: id,
      second: id,
      guidePaths: z.array(path).optional(),
      unit: z
        .object({
          neckline: z.tuple([section, section, section]),
          splitPaths: z.tuple([path, path]),
          tableOffsetsMm: z.tuple([scalar, scalar, scalar, scalar]),
          leafOffsetM: size,
        })
        .nullable()
        .optional(),
      returnStitches: z.array(z.tuple([fraction, fraction])).optional(),
      liftM: scalar,
      depthM: scalar,
      sewingFrames: z.record(z.string(), z.number().positive().int()),
    })
    .optional(),
});
export type PanelLayout = z.infer<typeof layoutSchema>;
// Old archives recorded the joining seam but omitted its return path.
// Only inherit the original source's fields for the very same pair.
// An explicitly empty array means that the user removed those stitches.
export function restoredPanelLayout(
  saved?: PanelLayout,
  source?: PanelLayout,
): PanelLayout | undefined {
  if (!saved) return source;
  const { stage } = saved;
  const base = source?.stage;
  if (
    !stage ||
    !base ||
    stage.seam !== base.seam ||
    stage.first !== base.first ||
    stage.second !== base.second
  )
    return saved;
  return {
    ...saved,
    layerReferenceMassKg: saved.layerReferenceMassKg ?? source?.layerReferenceMassKg,
    buttonRow: saved.buttonRow === undefined ? source?.buttonRow : saved.buttonRow,
    meshDetail: saved.meshDetail ?? source?.meshDetail,
    labels: saved.labels ?? source?.labels,
    layers: saved.layers ?? source?.layers,
    inspections: saved.inspections ?? source?.inspections,
    stage: {
      ...stage,
      returnStitches: stage.returnStitches ?? base.returnStitches,
      guidePaths: stage.guidePaths ?? base.guidePaths,
      unit: stage.unit === undefined ? base.unit : stage.unit,
    },
  };
}

export function samePlacement(placed: ShirtPlacement, original: ShirtPlacement | undefined) {
  return (
    original !== undefined &&
    placed.sourceOriginM.every((value, i) => value === original.sourceOriginM[i]) &&
    placed.rotationRowMajor.every((value, i) => value === original.rotationRowMajor[i]) &&
    placed.translationM.every((value, i) => value === original.translationM[i])
  );
}
type Range = Readonly<{ pieceId: string; vertexOffset: number; vertexCount: number }>;
// A manual move acts on a wrapped surface just as it does on the
// flat preview. Convert from the initial rigid frame to the edited
// frame without changing distances or turning the panel inside out.
export function moveWrappedPanel(
  world: Float32Array,
  range: Pick<Range, 'vertexOffset' | 'vertexCount'>,
  initial: ShirtPlacement,
  edited: ShirtPlacement,
) {
  const { rotationRowMajor: a, translationM: start, sourceOriginM: origin } = initial;
  const { rotationRowMajor: b, translationM: end, sourceOriginM: next } = edited;
  const stop = range.vertexOffset + range.vertexCount;
  for (let v = range.vertexOffset; v < stop; v++) {
    const k = v * 4;
    const x = world[k]! - start[0];
    const y = world[k + 1]! - start[1];
    const z = world[k + 2]! - start[2];
    const u = a[0] * x + a[3] * y + a[6] * z + (origin[0] - next[0]);
    const w = a[1] * x + a[4] * y + a[7] * z + (origin[1] - next[1]);
    const h = a[2] * x + a[5] * y + a[8] * z + (origin[2] - next[2]);
    world[k] = end[0] + b[0] * u + b[1] * w + b[2] * h;
    world[k + 1] = end[1] + b[3] * u + b[4] * w + b[5] * h;
    world[k + 2] = end[2] + b[6] * u + b[7] * w + b[8] * h;
  }
}

// All distances refer to the layout saved in the project. Apply in
// order and skip a linked group if the operator moved any of its pieces.
// Each step acts only on XYZ, keeping constraints, UV and mass intact.
export function layPanels(
  world: Float32Array,
  ranges: readonly Range[],
  placements: readonly ShirtPlacement[],
  defaults: readonly ShirtPlacement[],
  layout: PanelLayout | undefined,
  onlyBend = false,
) {
  if (!layout) return;
  const unchanged = new Set(
    placements
      .filter((p) =>
        samePlacement(
          p,
          defaults.find((d) => d.pieceId === p.pieceId),
        ),
      )
      .map((p) => p.pieceId),
  );
  for (const step of layout.steps) {
    if (onlyBend && step.kind !== 'bend') continue;
    if (!unchanged.has(step.piece) || step.together?.some((k) => !unchanged.has(k))) continue;
    const panel = ranges.find((r) => r.pieceId === step.piece);
    if (!panel) continue;
    for (let i = panel.vertexOffset; i < panel.vertexOffset + panel.vertexCount; i++) {
      const k = i * 4,
        x = world[k]!,
        y = world[k + 1]!,
        z = world[k + 2]!;
      if (step.kind === 'arc') {
        const a = x * step.radiansPerM,
          offset = (z - step.baseZM) * step.depthScale;
        world[k] = Math.sin(a) * (step.radiusXM + offset);
        world[k + 1] = y + step.liftM;
        world[k + 2] = step.centreZM - Math.cos(a) * (step.radiusZM + offset);
        continue;
      }
      const [start, end] = step.blendY;
      const t = Math.max(0, Math.min(1, (y - start) / (end - start)));
      const blend = t * t * (3 - 2 * t);
      world[k + 1] = y + step.liftM * blend;
      if (step.kind === 'align') {
        world[k + 2] = z + blend * (step.depthM - z);
      } else {
        const a = ((Math.PI / 2) * x) / step.quarterArcM;
        world[k] = x + (step.radiusXM * Math.sin(a) - x) * blend;
        world[k + 2] = z + (step.centreZM + step.radiusZM * Math.cos(a) - z) * blend;
      }
    }
  }
}
