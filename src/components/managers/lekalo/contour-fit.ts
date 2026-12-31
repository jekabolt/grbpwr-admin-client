import type { SpanAddress } from './desk-chain';
import { seamChains } from './seam-chain';
import { editableSeamSpan } from './contour-seam-span';
import type { EdgeLengthAnchor } from './edge-length';
import type { ShirtFixture } from './fixture';
import { inspectSeam, locateShift, validateShift } from './contour-seams';
import { measured, reviewContour, type ContourPlan, type PairStep } from './contour-review';

type Review = ReturnType<typeof reviewContour>;
export type Change = Review['seams'][number];
export type Snapshot = { plan: ContourPlan; review: Review };
export type Adjustment = Snapshot & {
  step: PairStep;
  delta: number;
  seamId: string;
  automatic: boolean;
};
export type Context = { original: ShirtFixture; active: string; skipped: ReadonlySet<string> };

export function cutFor(
  fixture: ShirtFixture,
  change: Change,
  pieceId: string,
  address?: SpanAddress,
) {
  const row = change.row;
  if (
    !row ||
    row.passes ||
    row.seam.zipper ||
    row.seam.foldPly ||
    row.seam.joinedPlyOf ||
    row.seam.equalLength
  )
    return;
  const { seam } = row;
  if (address) {
    const span = seamChains(seam)[address.side][address.index];
    if (!span || span.pieceId !== pieceId) return;
    return editableSeamSpan(fixture, seam, span, address.side === 0);
  }
  const sides = [
    seam.sideA,
    ...(seam.sideATail ?? []),
    seam.sideB,
    ...(seam.sideBTail ?? []),
  ].filter((s) => s.pieceId === pieceId);
  if (sides.length !== 1) return;
  const side = sides[0]!;
  const isA = side === seam.sideA || !!seam.sideATail?.includes(side);
  return editableSeamSpan(fixture, seam, side, isA);
}

function samePairs(before: Change['row'], after: Change['row']) {
  if (
    !after ||
    after.notches?.message ||
    before?.notches?.countA !== after.notches?.countA ||
    before?.notches?.countB !== after.notches?.countB ||
    before?.notches?.sections?.length !== after.notches?.sections?.length ||
    before?.notches?.sections?.some((p, i) => after.notches?.sections?.[i]?.key !== p.key)
  )
    throw new Error('The notch pairs changed. Check this seam in Walk.');
}

// Compare every trial against the same parent and measure the actual joined span.
// A trimmed or projected seam may only use part of the adjusted segment.
export function fitPair(
  ctx: Context,
  parent: Snapshot,
  change: Change,
  pieceId: string,
  anchor: EdgeLengthAnchor,
  manual?: number,
  address?: SpanAddress,
): Adjustment {
  const { row, prior } = change;
  const { plan, review } = parent;
  if (!row || !prior || row.passes || row.notches?.message)
    throw new Error('Check this join in Walk before adjusting it.');
  if (manual !== undefined && (!Number.isFinite(manual) || Math.abs(manual) < 0.005))
    throw new Error('Enter a nonzero change in mm.');
  const read = (candidate: ShirtFixture) => measured(candidate, ctx.skipped).rows.get(change.id);
  function finish(child: ContourPlan, step: PairStep, delta: number) {
    const watch = new Set(review.seams.map((s) => s.id));
    const next = reviewContour(
      ctx.original,
      child.candidate,
      ctx.active,
      ctx.skipped,
      review.tolerance,
      undefined,
      undefined,
      watch,
    );
    if (!next.seams.some((s) => s.id === change.id))
      throw new Error('The adjusted seam cannot be verified.');
    return {
      plan: child,
      step,
      delta,
      seamId: change.id,
      review: next,
      automatic: manual === undefined,
    };
  }
  if (change.check.kind === 'notch') {
    const level = inspectSeam(prior, row, review.tolerance).level;
    const { repair } = locateShift(plan.candidate, pieceId, prior, row, level, manual, address);
    if (!repair) throw new Error('This notch is fixed or cannot be moved here. Check it in Walk.');
    const step = { pieceId, repair };
    const child = plan.adjust(step);
    const after = read(child.candidate);
    samePairs(row, after);
    if (manual === undefined) validateShift(after, repair);
    else {
      const side = (address ? address.side === 0 : row.seam.sideA.pieceId === pieceId) ? 'a' : 'b';
      const at = repair.index;
      const moved = after?.notches?.sections?.[at]?.[side];
      if (moved === undefined || Math.abs(moved - row.notches!.sections![at]![side] - manual) > 0.1)
        throw new Error('Cannot place this notch precisely.');
    }
    return finish(child, step, repair.delta);
  }
  const cut = cutFor(plan.candidate, change, pieceId, address);
  if (!cut) throw new Error('Select one unlocked seam edge to adjust.');
  const { start, end, isA, length, reverse } = cut;
  const fixed = reverse && anchor !== 'center' ? (anchor === 'start' ? 'end' : 'start') : anchor;
  const side = isA ? 'a' : 'b';
  const auto = manual === undefined;
  if (auto && Math.abs(row.differenceMm) < 0.02)
    throw new Error('The total length already matches. Check the individual sections.');
  if (auto && !address && (row.seam.sideATail?.length || row.seam.sideBTail?.length))
    throw new Error('Choose a manual change for this multi-piece seam.');
  let prev = 0;
  let residual = auto ? row.differenceMm : -manual;
  let slope = auto && isA ? -row.ratio : 1;
  for (let i = 0; i < 6; i++) {
    const shift = prev - residual / slope;
    const target = length + shift;
    if (!Number.isFinite(target) || target < 1 || target > 2000 || Math.abs(shift) >= length) break;
    const step: PairStep = {
      pieceId,
      target: { start, end, lengthMm: target },
      move: {
        vertexId: start,
        endVertexId: end,
        // Blend the displacement into adjacent vertices just like the normal
        // length tool. Hard-locking the next sample can leave a kink at a curve.
        edgeLength: { scale: target / length, anchor: fixed },
        dx: 0,
        dy: 0,
        radius: Math.min(2000, Math.max(12, Math.min(70, length / 3), Math.abs(shift) * 2)),
      },
    };
    const child = plan.adjust(step);
    const after = read(child.candidate);
    if (!after) throw new Error('The new stitch line cannot be measured.');
    samePairs(row, after);
    const delta = after[side] - row[side];
    const error = auto ? after.differenceMm : delta - manual;
    if (Math.abs(error) < 0.01) {
      if (Math.abs(delta) < 0.005) break;
      return finish(child, step, delta);
    }
    slope = (error - residual) / (shift - prev);
    if (!Number.isFinite(slope) || Math.abs(slope) < 0.01) break;
    prev = shift;
    residual = error;
  }
  throw new Error('Could not reach that length. Try another anchor or a smaller change.');
}
