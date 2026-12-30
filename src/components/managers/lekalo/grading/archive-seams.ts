import { z } from 'zod';
import { allowancePressSchema, sectionEaseSchema } from '../seam-pressing';
import { zipperSchema } from '../zipper';
import { seamFinishSchema } from '../seam-finish';

const identifier = z.string().trim().min(1);
const customSpan = z.object({
  pieceId: identifier,
  from: identifier,
  to: identifier,
  crossesOrigin: z.boolean().optional(),
  walkBackward: z.literal(true).optional(),
  trim: z.tuple([z.number().gte(0).lt(1), z.number().gte(0).lt(1)]).optional(),
});
export const archivedSeamsSchema = z
  .array(
    z.object({
      id: identifier,
      name: identifier,
      direction: z.enum(['same', 'reversed']),
      operationNumber: z.number().int().positive().optional(),
      techCardSeamKey: identifier.optional(),
      techCardOperationNumber: z.number().int().positive().optional(),
      techCardOperationHistoryKey: identifier.optional(),
      a: customSpan,
      b: customSpan,
      aTail: z.array(customSpan).max(15).optional(),
      bTail: z.array(customSpan).max(15).optional(),
      preserveBaseGeometry: z.literal(true).optional(),
      replaceBaseSpans: z.literal(true).optional(),
      symmetryPeer: identifier.optional(),
      stitchOn: z.enum(['sewing', 'cut']).optional(),
      notchSections: z.literal(true).optional(),
      proportional: z.literal(true).optional(),
      skipFoldMirror: z.literal(true).optional(),
      pressFlat: z.literal(true).optional(),
      equalLength: z.literal(true).optional(),
      allowancePress: allowancePressSchema.optional(),
      sectionEase: sectionEaseSchema.optional(),
      plannedRatio: z.number().positive().optional(),
      finish: seamFinishSchema.optional(),
      zipper: zipperSchema.optional(),
    }),
  )
  .max(2_000);
