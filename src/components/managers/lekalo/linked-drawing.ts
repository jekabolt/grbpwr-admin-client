import type { ShirtFixture } from './fixture';
import { assertInternalGeometry } from './internal-drawing';
import { syncStations, type PairOrigins } from './internal-pairs';
import {
  hasConstructionLinks,
  markPath,
  patternReferences,
  patternBindingDependsOn,
  patternMarkControls,
  validateMarkRelations,
  type PatternMark,
} from './pattern-marks';

// Keep both marks in one undo step. The other panel may have a shorter
// reference or a different start, so resolving just the picked point is not enough.
export function prepareDrawingEdit(
  fixture: ShirtFixture,
  previous: readonly PatternMark[],
  changes: readonly PatternMark[],
  origins?: PairOrigins,
) {
  if (!origins && !previous.some(hasConstructionLinks) && !changes.some(hasConstructionLinks))
    return changes;
  const marks = syncStations(previous, changes, origins);
  validateMarkRelations(marks);
  const drawing = { ...fixture, authoredPatternMarks: marks };
  const prior = new Map(previous.map((m) => [m.id, m]));
  for (const m of marks) {
    if (!m.stationPair || m === prior.get(m.id)) continue;
    if (patternMarkControls(drawing, m).results.some((r) => !r.geometry)) {
      const piece =
        fixture.pieceDisplayNames.get(m.pieceId) ??
        fixture.panelLayout?.labels?.[m.pieceId] ??
        m.pieceId;
      throw Error(piece + ' · The matching line is too short. Choose a smaller distance.');
    }
    assertInternalGeometry(drawing, { ...m, beginsOnEdge: true }, markPath(drawing, m));
  }
  return marks;
}

// Evaluate the entire chain on a temporary drawing. Moving the height guide
// can invalidate a pocket even when the guide itself fits on the piece.
export function linkedDrawingPreview(
  fixture: ShirtFixture,
  marks: readonly PatternMark[],
  guide: PatternMark,
) {
  const drawing = {
    ...fixture,
    authoredPatternMarks: marks.map((m) => (m.id === guide.id ? guide : m)),
  };
  return marks.flatMap((m) => {
    if (
      !patternReferences(m).length ||
      m.id === guide.id ||
      m.pieceId !== guide.pieceId ||
      !patternBindingDependsOn(marks, m.id, guide.id)
    )
      return [];
    const name = m.text?.trim() || (m.mode === 'drill' ? 'Linked point' : 'Linked shape');
    if (patternMarkControls(drawing, m).results.some((r) => !r.geometry))
      throw Error(name + ' would lose its reference. Adjust the guide.');
    const path = markPath(drawing, m);
    try {
      assertInternalGeometry(drawing, m.mode === 'drill' ? { ...m, beginsOnEdge: true } : m, path);
    } catch {
      throw Error(name + ' would move outside the piece. Adjust the guide.');
    }
    return [{ id: m.id, path }];
  });
}
