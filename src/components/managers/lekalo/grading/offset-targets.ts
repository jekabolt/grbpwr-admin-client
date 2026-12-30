import type { ShirtFixture } from '../fixture';
import { seamChains } from '../seam-chain';
import { planSeamWalk } from '../seam-walk';
import { seamSpanFromSide, type ShirtCustomSeam, type ShirtSeamSpan } from '../sewing';

const span = (s: ShirtSeamSpan) => [
  s.pieceId,
  s.from,
  s.to,
  !!s.crossesOrigin,
  s.trim,
  !!s.walkBackward,
];
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

// A target authored in Walk is stored as a seam override even when it
// retains the original spans. Only permit that case, never a new join.
export function verifyOffsetTargets(
  base: ShirtFixture,
  before: ShirtFixture,
  after: ShirtFixture,
  edits: readonly ShirtCustomSeam[],
  changed: ReadonlySet<string>,
) {
  for (const edit of edits) {
    const touches = ({ pieceId }: { pieceId: string }) => changed.has(pieceId);
    const original = base.seams.filter((s) => s.id === edit.id);
    if (
      ![edit.a, edit.b, ...(edit.aTail ?? []), ...(edit.bTail ?? [])].some(touches) &&
      !original.some((s) => seamChains(s).flat().some(touches))
    )
      continue;
    const source = original[0];
    if (
      original.length !== 1 ||
      edits.filter((s) => s.id === edit.id).length !== 1 ||
      !edit.preserveBaseGeometry ||
      edit.replaceBaseSpans ||
      edit.aTail?.length ||
      edit.bTail?.length ||
      edit.symmetryPeer ||
      edit.finish ||
      edit.zipper ||
      edit.allowancePress ||
      edit.pressFlat ||
      edit.proportional ||
      edit.skipFoldMirror ||
      edit.direction !== source.direction ||
      edit.stitchOn !== source.stitchOn ||
      edit.stitchOn === 'cut' ||
      (!edit.sectionEase?.length && !edit.equalLength && edit.plannedRatio === undefined) ||
      source.sideATail?.length ||
      source.sideBTail?.length ||
      source.finish ||
      source.zipper ||
      source.proportional ||
      source.skipFoldMirror ||
      source.pressFlat ||
      source.allowancePress ||
      !same(span(edit.a), span(seamSpanFromSide(source.sideA))) ||
      !same(span(edit.b), span(seamSpanFromSide(source.sideB)))
    )
      throw Error('Open this size in Contour Edit to review linked construction.');
    const check = (fixture: ShirtFixture) => {
      const seams = fixture.seams.filter((s) => s.id === edit.id);
      const seam = seams[0];
      if (
        seams.length !== 1 ||
        seam.direction !== edit.direction ||
        seam.stitchOn !== edit.stitchOn ||
        seam.sideATail?.length ||
        seam.sideBTail?.length ||
        seam.plannedRatio !== edit.plannedRatio ||
        seam.equalLength !== edit.equalLength ||
        !same(seam.sectionEase, edit.sectionEase) ||
        !same(seam.sideA.vertexIds, source.sideA.vertexIds) ||
        !same(seam.sideB.vertexIds, source.sideB.vertexIds) ||
        !same(span(edit.a), span(seamSpanFromSide(seam.sideA))) ||
        !same(span(edit.b), span(seamSpanFromSide(seam.sideB)))
      )
        return;
      const plan = planSeamWalk(fixture, seam);
      if (plan.status !== 'ready' || plan.staleEase || !plan.sections.length) return;
      return plan.sections.map((s) => [s.key, s.easeMm]);
    };
    const stations = check(before);
    if (!stations || !same(stations, check(after)))
      throw Error('Review notch pairs and ease on ' + source.name + ' before applying.');
  }
}
