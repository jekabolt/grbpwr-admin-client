import { z } from 'zod';
import { placementSchema } from '../piece-hold';
import { cellMm } from '../piece-mesh';
import { ironSchema } from '../iron';
import { clothFoldSchema } from '../cloth-fold';
import { pointLineBindingsSchema } from '../point-line-binding';
import { waistbandSchema } from '../waistband';
import { garmentLabelSchema } from '../garment-label';
import { reinforcementSchema } from '../reinforcement';
import { hardwareSchema, lacingSchema } from '../hardware';
import { buttonRowSchema } from '../button-finishing';
import { stitchFinishSchema } from '../stitch-finish';
import {
  validateMarkRelations,
  constructionLinkFields,
  canOrientLine,
  notchDistanceSchema,
  type PatternMark,
} from '../pattern-marks';

const identifier = z.string().trim().min(1);
const point = z.object({ x: z.number(), y: z.number() });

// Older project readers silently strip an extra "stitching" flag. Encode
// the reference in the required endpoint so they cannot measure on the cut.
const archiveDistance = notchDistanceSchema.or(
  z
    .object({
      from: z.enum(['stitching-start', 'stitching-end']),
      mm: notchDistanceSchema.shape.mm,
    })
    .strict()
    .transform(
      ({ from, mm }): NonNullable<PatternMark['notchDistance']> => ({
        from: from === 'stitching-start' ? 'start' : 'end',
        mm,
        stitching: true,
      }),
    ),
);

export function encodeArchiveMark(mark: PatternMark) {
  const d = mark.notchDistance;
  if (!d?.stitching) return mark;
  return { ...mark, notchDistance: { from: 'stitching-' + d.from, mm: d.mm } };
}

// The main size and the companion sizes in one project use the same drawing format.
export const archiveMarksSchema = z.array(
  z
    .object({
      id: identifier,
      pieceId: identifier,
      mode: z.enum([
        'line',
        'curve',
        'polygon',
        'rectangle',
        'ellipse',
        'measure-point',
        'measure-line',
        'measure-edge',
        'callout',
        'pin',
        'topstitch-edge',
        'grainline',
        'cut-fold',
        'notch',
        'drill',
        'hardware',
        'lacing',
        'label',
      ]),
      points: z.array(point).max(256),
      text: z.string().optional(),
      stitchMm: z.number().min(1).max(10).optional(),
      clothFold: clothFoldSchema.optional(),
      iron: ironSchema.optional(),
      skipFitting: z.literal(true).optional(),
      meshMm: cellMm.optional(),
      hold: placementSchema.optional(),
      foldGuide: z.boolean().optional(),
      techCardFoldKey: identifier.optional(),
      techCardFoldKind: z.enum(['inward', 'outward', 'pleat', 'pleat_l', 'pleat_r']).optional(),
      foldAtSeam: z
        .object({
          seamId: z.string().min(1),
          side: z.enum(['a', 'b']),
          toward: z.literal('inside'),
        })
        .optional(),
      stitchFinish: stitchFinishSchema.optional(),
      tangentFractions: z.array(point.nullable()).max(256).optional(),
      incomingTangentFractions: z.array(point.nullable()).max(256).optional(),
      seamTrim: z.tuple([z.number().gte(0).lt(1), z.number().gte(0).lt(1)]).optional(),
      stitchOn: z.enum(['sewing', 'cut']).optional(),
      edges: z.tuple([identifier, identifier]).optional(),
      edgeFraction: z.number().min(0).max(1).optional(),
      notchDistance: archiveDistance.optional(),
      pinScope: z.enum(['box', 'lasso', 'piece']).optional(),
      drillDiameterMm: z.number().positive().max(50).optional(),
      placementKind: z.enum(['drill', 'landmark', 'button', 'buttonhole']).optional(),
      placementSizeMm: z.number().min(1).max(100).optional(),
      buttonRow: buttonRowSchema.optional(),
      hardware: hardwareSchema.optional(),
      reinforcement: reinforcementSchema.optional(),
      garmentLabel: garmentLabelSchema.optional(),
      waistband: waistbandSchema.optional(),
      lacing: lacingSchema.optional(),
      guideline: z.boolean().optional(),
      beginsOnEdge: z.boolean().optional(),
      ...constructionLinkFields,
      offsetFrom: z.literal('seam').optional(),
      pointBindings: pointLineBindingsSchema.optional(),
      offsetMm: z.number().min(0.5).max(130).optional(),
    })
    .refine(
      (m) => !m.pointBindings?.some((b) => b.direction) || canOrientLine(m),
      'Unsupported point constraint. Direction requires a straight line with two ends.',
    ),
);

export function validateArchiveMarks(
  marks: readonly PatternMark[] | undefined,
  pieceIds: readonly string[],
) {
  if (
    marks?.some(
      ({ mode, notchDistance, edges }) =>
        notchDistance && (mode !== 'notch' || !edges || edges[0] === edges[1]),
    )
  )
    throw new Error('A fixed notch needs two distinct contour points.');
  const held = new Set<string>();
  for (const mark of marks ?? []) {
    if (!mark.hold) continue;
    const key = JSON.stringify([mark.pieceId, 'frozen' in mark.hold]);
    if (
      mark.mode !== 'line' ||
      !mark.guideline ||
      !pieceIds.includes(mark.pieceId) ||
      held.has(key)
    )
      throw new Error('Invalid held piece.');
    held.add(key);
  }
  const skipped = new Set<string>();
  for (const mark of marks ?? []) {
    if (!mark.skipFitting) continue;
    if (
      mark.mode !== 'line' ||
      !mark.guideline ||
      mark.points.length ||
      mark.meshMm ||
      mark.hold ||
      mark.iron ||
      mark.clothFold ||
      !pieceIds.includes(mark.pieceId) ||
      skipped.has(mark.pieceId)
    )
      throw new Error('Invalid skipped piece.');
    skipped.add(mark.pieceId);
  }
  if (skipped.size && skipped.size === pieceIds.length) throw new Error('Missing active fabric.');
  const meshed = new Set<string>();
  for (const mark of marks ?? []) {
    if (mark.meshMm === undefined) continue;
    if (
      mark.mode !== 'line' ||
      !mark.guideline ||
      !pieceIds.includes(mark.pieceId) ||
      meshed.has(mark.pieceId)
    )
      throw new Error('Invalid mesh piece.');
    meshed.add(mark.pieceId);
  }
  if (
    marks?.some(
      ({ iron, pieceId, mode, guideline }) =>
        iron &&
        (mode !== 'line' ||
          !guideline ||
          iron.upper.pieceId !== pieceId ||
          !pieceIds.includes(pieceId) ||
          !pieceIds.includes(iron.lower.pieceId)),
    )
  )
    throw new Error('Missing iron layer.');
  if (
    marks?.some(
      (m) =>
        m.foldAtSeam &&
        (m.mode !== 'line' ||
          !m.foldGuide ||
          !m.guideline ||
          m.iron ||
          m.clothFold ||
          m.points.length < 2 ||
          !pieceIds.includes(m.pieceId)),
    )
  )
    throw new Error('Invalid fold at seam.');
  if (marks) validateMarkRelations(marks);
}
