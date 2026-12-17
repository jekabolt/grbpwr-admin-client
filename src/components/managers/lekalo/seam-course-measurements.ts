import { savedClothFolds } from './cloth-fold';
import { foldedJoints, seamSpacingMm } from './folded-seam';
import type { ShirtFixture, ShirtSeam } from './fixture';

const courses = new WeakMap<ShirtFixture, ReturnType<typeof foldedJoints>>();

export function foldedCourses(fixture: ShirtFixture) {
  const cached = courses.get(fixture);
  if (cached) return cached;
  const turns = fixture.authoredPatternMarks?.some((mark) => mark.clothFold?.preFold)
    ? savedClothFolds(fixture)
    : [];
  const joints = foldedJoints(fixture, turns, seamSpacingMm);
  courses.set(fixture, joints);
  return joints;
}

export function measuredFoldedSeam(fixture: ShirtFixture, seam: ShirtSeam) {
  const joint = foldedCourses(fixture).get(seam.id);
  if (!joint) return;
  const [a, b] = joint.chainMetrics.lengthsM;
  return { lengths: [a * 1000, b * 1000] as const, backing: joint.backing };
}
