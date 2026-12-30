import { z } from 'zod';
const anchor = z.strictObject({
  from: z.string(),
  to: z.string(),
  ratio: z.number().min(0).max(1),
});
const part = z.strictObject({
  pieceId: z.string(),
  sewing: z.boolean(),
  a: anchor,
  b: anchor,
  mode: z.enum(['distance', 'depth', 'horizontal', 'along', 'width']),
  reverse: z.boolean().optional(),
  level: z.number().finite().optional(),
});
export const watchSchema = z.strictObject({
  id: z.string(),
  pom: z.string().optional(),
  goal: z.number().finite().positive().optional(),
  parts: z.array(part),
});
export type Watch = z.infer<typeof watchSchema>;
export type MeasurePart = z.infer<typeof part>;
export type MeasureAnchor = z.infer<typeof anchor>;

const id = z.string().min(1);
const ref = z.strictObject({ pieceId: id, sewing: z.boolean(), at: id, end: id });
export const ruleSchema = z.strictObject({
  id,
  pieceId: id,
  label: id,
  spec: z.discriminatedUnion('kind', [
    z.strictObject({ kind: z.enum(['point', 'corner', 'tangent']), sewing: z.boolean(), at: id }),
    z.strictObject({ kind: z.literal('direction'), line: ref, relative: ref.optional() }),
    z.strictObject({ kind: z.literal('length'), watch: watchSchema }),
    z.strictObject({ kind: z.literal('ease'), seam: id }),
  ]),
  values: z.array(z.number().finite()).min(1),
});
export type Rule = z.infer<typeof ruleSchema>;
