import { z } from 'zod';

export const finishMaterialSchema = z.object({
  id: z.number().int().positive(),
  name: z.string().min(1),
  code: z.string().optional(),
});
export type FinishMaterial = z.infer<typeof finishMaterialSchema>;

export function finishMaterialLabel({ code, name }: FinishMaterial) {
  return [code, name].filter(Boolean).join(' · ');
}

export type FinishMaterialGroup =
  | 'seam'
  | 'edge'
  | 'band'
  | 'thread'
  | 'zipper'
  | 'tape'
  | 'boning'
  | 'interfacing'
  | 'hardware'
  | 'label';
