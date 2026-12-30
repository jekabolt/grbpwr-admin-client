import { z } from 'zod';

// Fitting owns these fields. Keep its extra attributes intact across local drafts,
// IndexedDB and archive saves, without interpreting cloth as a sewing instruction.
const pieceId = z
  .string()
  .min(1)
  .refine((id) => !['__proto__', 'constructor', 'prototype'].includes(id));
const id = z.string().min(1);
export const heldTapes = ['chest', 'waist', 'high hip', 'hip'] as const;
export type HeldTape = (typeof heldTapes)[number];
const runSchema = z.strictObject({
  pieceId,
  target: z.discriminatedUnion('type', [
    /** Outline vertices, walked the way the outline runs. */
    z.strictObject({ type: z.literal('edge'), from: id, to: id }),
    z.strictObject({ type: z.literal('line'), markId: id }),
  ]),
  /** The hold walks this run from its end to its start. */
  back: z.literal(true).optional(),
});
export const edgeHoldSchema = z.strictObject({
  id,
  /** `body`: every point goes to the nearest place of the body. */
  to: z.enum([...heldTapes, 'body', 'place']),
  release: z.enum(['hand', 'sewn']),
  runs: z.array(runSchema).min(1).max(64),
});
export const projectExtensions = z.object({
  edgeHolds: z.array(edgeHoldSchema).max(64).optional(),
  arrangement: z
    .record(
      pieceId,
      z.looseObject({
        point: z.string().min(1),
        x: z.number(),
        y: z.number(),
        offset: z.number().optional(),
        rotation: z.number().optional(),
      }),
    )
    .optional(),
  fabrics: z
    .array(
      z.looseObject({
        id: z.string().min(1),
        name: z.string(),
        kind: z.string(),
        weightGsm: z.number().optional(),
      }),
    )
    .optional(),
});
export type ProjectExtensions = z.infer<typeof projectExtensions>;
