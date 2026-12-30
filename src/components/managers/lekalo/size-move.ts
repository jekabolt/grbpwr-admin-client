import { z } from 'zod';
export const sizeMoveSchema = z
  .object({
    piece: z.string().min(1),
    vertex: z.string().min(1),
    sewing: z.boolean(),
    x: z.number().finite(),
    y: z.number().finite(),
    dx: z.number().finite(),
    dy: z.number().finite(),
  })
  .strict();
export type SizeMove = z.infer<typeof sizeMoveSchema>;
