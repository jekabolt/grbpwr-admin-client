import { z } from 'zod';

const point = z.object({ x: z.number().finite(), y: z.number().finite() });
const key = z.string().min(1);
const role = z.enum(['cut-boundary', 'sewing-boundary']);
export const facingParams = z.object({
  widthMm: z.number().min(1).max(200),
  allowanceMm: z.number().min(0).max(50),
  trimStartMm: z.number().finite().nonnegative(),
  trimEndMm: z.number().finite().nonnegative(),
  side: z.enum(['inside', 'outside']),
});
export const facingRecipe = facingParams.extend({
  pieceId: key,
  reference: z.object({ kind: z.literal('boundary'), role, from: key, to: key }),
  path: z.array(point).min(2),
});
export const facingRow = facingParams
  .extend({
    sourceId: key,
    sourceSize: key,
    role,
    start: z.number().int().nonnegative(),
    end: z.number().int().nonnegative(),
    reverse: z.boolean(),
    manual: z.literal(true).optional(),
    source: z.array(point).min(3),
    sewing: z.array(point).min(3),
    length: z.number().positive().finite(),
    state: z.enum(['follow', 'frozen', 'detached']),
  })
  .refine(
    (r) => r.start !== r.end && r.start < r.source.length && r.end < r.source.length,
    'Invalid facing interval.',
  );
export type FacingRecipe = z.infer<typeof facingRecipe>;
export type FacingRow = z.infer<typeof facingRow>;
export type FacingParams = z.infer<typeof facingParams>;
