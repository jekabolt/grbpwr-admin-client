import { resolveLandmark, tasks, type Landmark } from '../desk-landmarks';
import type { ShirtFixture } from '../fixture';

// Grading can move a reference with its material, but cannot repair a lost
// Fit reference. A stale reference on another piece must not block a draft.
export function checkFitLandmarks(
  before: ShirtFixture,
  after: ShirtFixture,
  references?: readonly Landmark[],
) {
  for (const ref of references ?? []) {
    if (resolveLandmark(after, ref) || !resolveLandmark(before, ref)) continue;
    const piece = before.pieceDisplayNames.get(ref.pieceId) ?? ref.pieceId;
    throw Error(
      piece + ' · ' + tasks[ref.task] + ' would lose its reference. Check the points in Fit.',
    );
  }
}
