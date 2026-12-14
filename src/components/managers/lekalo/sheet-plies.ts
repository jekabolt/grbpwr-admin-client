import { pathOf } from 'lib/grade-map/geom';
import { sameRunLen } from 'lib/seams/resolve';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { seamChains } from './seam-chain';
import { sheetStitchIntervals } from './sheet-walk';
import { foldedPly } from './sheet-fold-plies';

// A joining operation can pick both edges of an already sewn unit.
// The host passes along BOTH plies, not half along one and half along
// the other. The first operation fixes their relative directions.
// Keep one editable join and expand it only for placement and fitting.
export function sheetStitches(fixture: ShirtFixture, active: readonly ShirtSeam[]): ShirtSeam[] {
  const card = fixture.sheetLayers?.card;
  if (!card) return active.flatMap(sheetStitchIntervals);
  const steps = card.operations;
  const folded = new Map(
    card.seams.flatMap((s) =>
      s.throughFold && !s.review ? [[s.seam_key, s.throughFold] as const] : [],
    ),
  );
  const live = new Set(
    card.seams
      .filter(
        (r) =>
          r.status === 'confirmed' && (!r.stale || fixture.sheetLayers?.verified?.has(r.seam_key)),
      )
      .map((r) => r.seam_key),
  );
  const length = (side: ShirtSide) =>
    side.fitSewingSamples && pathOf(side.fitSewingSamples, false)?.total;
  const matches = (base: ShirtSide, ply: ShirtSide) => {
    const a = base.fitSewingSamples,
      b = ply.fitSewingSamples;
    return (
      base.pieceId === ply.pieceId &&
      !!a &&
      !!b &&
      a.length === b.length &&
      a.every((p, i) => p.x === b[i]!.x && p.y === b[i]!.y)
    );
  };
  function through(
    join: ShirtSeam,
    pair: readonly ShirtSide[],
    host: readonly ShirtSide[],
    a: boolean,
  ) {
    if (pair.length !== 2 || !host.length || active.some((s) => s.id === join.id + '-ply')) return;
    const one = pair[0]!,
      two = pair[1]!;
    if (
      one.pieceId === two.pieceId ||
      host.some((s) => s.pieceId === one.pieceId || s.pieceId === two.pieceId)
    )
      return;
    const span = host.reduce((sum, s) => sum + (length(s) ?? NaN), 0);
    if (!(span > 0) || !pair.every((s) => sameRunLen(length(s) ?? NaN, span))) return;
    const now = steps.filter((op) => op.seamKeys?.includes(join.id));
    if (now.length !== 1) return;
    const prior = active.filter(
      (s) =>
        live.has(s.id) &&
        s.operationNumber < join.operationNumber &&
        !s.sideATail?.length &&
        !s.sideBTail?.length &&
        !s.zipper &&
        ((matches(s.sideA, one) && matches(s.sideB, two)) ||
          (matches(s.sideB, one) && matches(s.sideA, two))) &&
        steps.some(
          (op) =>
            op.seamKeys?.includes(s.id) &&
            op.operationNumber < now[0]!.operationNumber &&
            op.outputUnitKey &&
            now[0]!.inputKeys?.includes(op.outputUnitKey),
        ),
    );
    if (prior.length !== 1) return;
    const first = prior[0]!;
    const reverse = join.direction === 'reversed';
    const flip = [first.sideA, first.sideB, one, two].reduce(
      (r, s) => r !== !!s.walkBackward,
      first.direction === 'reversed',
    );
    const order = !a && reverse ? [two, one] : [one, two];
    return order.map(
      (ply, i): ShirtSeam => ({
        ...join,
        id: i ? join.id : join.id + '-ply',
        joinedPlyOf: join.id,
        ...(a ? { sideA: ply, sideATail: undefined } : { sideB: ply, sideBTail: undefined }),
        direction: reverse !== (i === 1 && flip) ? 'reversed' : 'same',
      }),
    );
  }
  return active.flatMap((join) => {
    if (
      live.has(join.id) &&
      join.proportional &&
      !join.notchSections &&
      !join.zipper &&
      !join.sectionEase
    ) {
      const [a, b] = seamChains(join);
      const left = through(join, a, b, true),
        right = through(join, b, a, false);
      if (left && !right) return left;
      if (right && !left) return right;
      const fold = folded.get(join.id);
      if (fold && !active.some((s) => s.id === join.id + '-fold-ply')) {
        const ply = foldedPly(fixture, join, fold, active);
        if (ply) return [ply, join];
      }
    }
    return sheetStitchIntervals(join);
  });
}
