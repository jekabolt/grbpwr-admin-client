import { z } from 'zod';
import type { ShirtFixture, ShirtSeam } from './fixture';
import { seamSpanFromSide, type ShirtCustomSeam } from './sewing';
import { planSeamWalk, type SeamWalkPlan } from './seam-walk';
import { sectionEaseSchema } from './seam-pressing';

export const easeSchema = z
  .object({ seam: z.string().min(1), sections: sectionEaseSchema })
  .strict();
export type EaseChange = z.infer<typeof easeSchema>;

export function easeWalk(f: ShirtFixture, seam: ShirtSeam) {
  if (seam.zipper || seam.equalLength || seam.joinedPlyOf || seam.intervalOf)
    throw Error('This join has a fixed length or separate sewing passes.');
  const walk = planSeamWalk(f, seam);
  if (walk.status === 'blocked') throw Error(walk.message);
  if (walk.staleEase || !walk.sections.length) throw Error('Review the notch pairs in Walk first.');
  return walk;
}
export function splitEase(plan: SeamWalkPlan, total: number) {
  const length = plan.sections.reduce((sum, s) => sum + s.aMm, 0);
  if (!Number.isFinite(total) || length <= 0) throw Error('Enter the planned extra length.');
  let used = 0;
  return plan.sections.map(({ aMm }, i) => {
    const v =
      i === plan.sections.length - 1
        ? total - used
        : Math.round(((total * aMm) / length) * 100) / 100;
    used += v;
    return Number(v.toFixed(4));
  });
}
export function applyEase(f: ShirtFixture, custom: readonly ShirtCustomSeam[], change: EaseChange) {
  const { seam: id, sections } = easeSchema.parse(change);
  const seam = f.seams.find((v) => v.id === id);
  if (!seam) throw Error('Missing seam. Review this size.');
  const walk = easeWalk(f, seam);
  if (
    walk.sections.length !== sections.length ||
    walk.sections.some(
      ({ key, aMm }, i) => key !== sections[i]?.section || aMm + sections[i]!.easeMm < 0.01,
    )
  )
    throw Error('Check the order of the notches and the planned length.');
  const edit = custom.find((s) => s.id === id) ?? {
    id,
    name: seam.name,
    direction: seam.direction,
    stitchOn: seam.stitchOn,
    a: seamSpanFromSide(seam.sideA),
    b: seamSpanFromSide(seam.sideB),
    preserveBaseGeometry: true as const,
    notchSections: seam.notchSections,
    proportional: seam.proportional,
    skipFoldMirror: seam.skipFoldMirror,
    finish: seam.finish,
    pressFlat: seam.pressFlat,
    allowancePress: seam.allowancePress,
  };
  const single = sections.length === 1;
  const updated: ShirtCustomSeam = {
    ...edit,
    sectionEase: single ? undefined : sections,
    plannedRatio: single ? 1 + sections[0]!.easeMm / walk.sections[0]!.aMm : undefined,
  };
  return custom.some((s) => s.id === id)
    ? custom.map((s) => (s.id === id ? updated : s))
    : [...custom, updated];
}
export const easeSignature = (s: ShirtSeam) => JSON.stringify([s.plannedRatio, s.sectionEase]);
