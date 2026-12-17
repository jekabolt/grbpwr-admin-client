import { z } from 'zod';

export const allowancePressSchema = z.enum(['open', 'toward-a', 'toward-b']);
export type AllowancePress = z.infer<typeof allowancePressSchema>;

export const sectionEaseSchema = z.array(z.object({
  section: z.string().min(1).max(2048),
  /** Planned extra length on side B relative to A, in millimetres. */
  easeMm: z.number().finite().min(-500).max(500),
})).max(32).superRefine((entries, ctx) => {
  if (new Set(entries.map(({ section }) => section)).size !== entries.length)
    ctx.addIssue({ code: 'custom', message: 'A seam section can have only one ease target.' });
});
export type SectionEase = z.infer<typeof sectionEaseSchema>;

export function updateSectionEase(existing: SectionEase | undefined, section: string, easeMm?: number) {
  const values = (existing ?? []).filter((entry) => entry.section !== section);
  if (easeMm !== undefined) values.push({ section, easeMm });
  return values.length ? sectionEaseSchema.parse(values) : undefined;
}

export function plannedSectionEase(ease: SectionEase | undefined, section: string, aMm: number) {
  const value = ease?.find((entry) => entry.section === section)?.easeMm;
  return value !== undefined && aMm + value >= 0.01 - 1e-8 ? value : undefined;
}

/** Fold a strip back over its own panel or leave it extending onto the joined panel. */
export function allowancePressAngle(press: AllowancePress, side: 'a' | 'b') {
  return press === 'open' || press === ('toward-' + side) ? 164 : 10;
}
