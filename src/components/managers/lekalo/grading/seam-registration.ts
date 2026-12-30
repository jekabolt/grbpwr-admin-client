import { z } from 'zod';
import type { ShirtFixture, ShirtSeam } from '../fixture';
import {
  pairSewingPaths,
  sewingRegistrationSide,
  type SavedSewingSide,
  type SewingNotch,
} from '../pair-sewing-paths';
import { minimumNotchSectionMm } from '../seam-span';

const mm = z.number().finite().nonnegative();
export const seamMatchSchema = z.object({
  size: z.string().min(1),
  seam: z.string().min(1),
  witness: z.string().min(1),
  pairs: z.array(z.object({ a: mm, b: mm })).max(512),
});
export type SeamMatch = z.infer<typeof seamMatchSchema>;
export type MatchStation = SeamMatch['pairs'][number];
export type MatchSide = NonNullable<ReturnType<typeof sewingRegistrationSide>>;
type Saved = {
  a: SavedSewingSide;
  b: SavedSewingSide;
  direction: 'same' | 'reversed';
};
export function seamMatchFor(fixture: ShirtFixture, seam: ShirtSeam) {
  if (
    !fixture.gradeSeamMatches?.length &&
    !fixture.gradingOrigin?.geometry.grading?.seamMatches?.length
  )
    return;
  const size = fixture.projection.sizeToken;
  const applies = (m: SeamMatch) => m.size === size && m.seam === seam.id;
  return (
    fixture.gradeSeamMatches?.find(applies) ??
    fixture.gradingOrigin?.geometry.grading?.seamMatches?.find(applies)
  );
}

export function registrationSource(size: string, seam: ShirtSeam, paths: Saved) {
  if (
    seam.stitchOn === 'cut' ||
    seam.proportional ||
    seam.foldPly ||
    seam.foldReflection ||
    seam.notchPlan ||
    seam.sectionEase?.length ||
    seam.zipper ||
    seam.joinedPlyOf ||
    seam.intervalOf
  )
    return;
  const a = sewingRegistrationSide('a', paths.a, false);
  const b = sewingRegistrationSide('b', paths.b, paths.direction === 'reversed');
  if (!a || !b || !(a.interior.length + b.interior.length + a.ends.length + b.ends.length)) return;
  const witness = JSON.stringify([seam.operationNumber, paths.direction, a.witness, b.witness]);
  return { a, b, size, seam: seam.id, witness, paths };
}
export type RegistrationSource = NonNullable<ReturnType<typeof registrationSource>>;
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6;
export const atMark = (side: MatchSide, mm: number) => side.interior.find((p) => near(p.arcMm, mm));
export function missingMarks(side: MatchSide, axis: keyof MatchStation, pairs: MatchStation[]) {
  return side.interior.filter((mark) => !pairs.some((p) => near(p[axis], mark.arcMm)));
}

// Every interior notch must be accounted for, exactly once. A virtual
// partner is anchored in millimetres from the sewing start, never in XY.
export function registeredPaths(source: RegistrationSource, record: SeamMatch) {
  if (
    source.seam !== record.seam ||
    source.size !== record.size ||
    source.witness !== record.witness
  )
    throw Error('Seam or marks changed. Review the match.');
  const { pairs } = record;
  for (const axis of ['a', 'b'] as const) {
    const side = source[axis];
    let last = 0;
    for (const pair of pairs) {
      const current = pair[axis];
      if (!Number.isFinite(current) || current <= last || current >= side.length)
        throw Error('Keep each pair in sewing order on both sides.');
      if (current - last < minimumNotchSectionMm || side.length - current < minimumNotchSectionMm)
        throw Error('Keep at least ' + minimumNotchSectionMm + ' mm between stops.');
      last = current;
    }
  }
  const ends = { a: source.a.length, b: source.b.length };
  const stops = [{ a: 0, b: 0 }, ...pairs, ends];
  const sections = stops.slice(1).map((end, i) => {
    const a = end.a - stops[i].a,
      b = end.b - stops[i].b;
    return { a, b, delta: b - a };
  });
  const a: SewingNotch[] = [],
    b: SewingNotch[] = [];
  for (const [index, pair] of pairs.entries()) {
    if (!atMark(source.a, pair.a) && !atMark(source.b, pair.b))
      throw Error('Select an existing notch on at least one side.');
    for (const axis of ['a', 'b'] as const) {
      const side = source[axis],
        mm = pair[axis];
      const mark: SewingNotch = atMark(side, mm)?.mark ?? {
        spanIndex: 0,
        point: side.at(mm),
        on: 'sewing',
      };
      (axis === 'a' ? a : b).push({ ...mark, matchKey: 'manual-' + index });
    }
  }
  if (source.b.reverse) b.reverse();
  const paths = {
    ...source.paths,
    a: { ...source.paths.a, notches: a },
    b: { ...source.paths.b, notches: b },
  };
  const plan = pairSewingPaths({ ...paths, spacingMm: 14 });
  if (plan.status !== 'matched') throw Error(plan.message);
  const actual = plan.pairs.filter((p) => p.notch);
  if (
    actual.length !== pairs.length ||
    actual.some((p, i) => !near(p.a.arcMm, pairs[i].a) || !near(p.b.arcMm, pairs[i].b))
  )
    throw Error('Review the station on this sewing path.');
  const remaining =
    missingMarks(source.a, 'a', pairs).length + missingMarks(source.b, 'b', pairs).length;
  return { paths, sections, remaining };
}

export function matchPreview(source: RegistrationSource, pairs: MatchStation[]) {
  const { size, seam, witness } = source;
  const record = seamMatchSchema.parse({
    size,
    seam,
    witness,
    pairs: [...pairs].sort((a, b) => a.a - b.a),
  });
  return { record, ...registeredPaths(source, record) };
}
