import { pathOf } from 'lib/grade-map/geom';
import { sameRunLen } from 'lib/seams/resolve';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { seamChains } from './seam-chain';
import { sheetStitchIntervals } from './sheet-walk';
import { foldedPly } from './sheet-fold-plies';
import { sharedFacingGrid } from './sheet-band-stitches';
import { pairShirtPatternSeam, savedShirtPatternSeam } from './fashioncraft-pattern-seams';
import { seamForNotchReview, shirtConstructionFeatures } from './sewing';
import { pairSewingPaths, sewingNotchDistances } from './pair-sewing-paths';
import { PATIMPORT } from 'lib/pattern-import/types';
import { seamSpacingMm } from './folded-seam';

// Keep optional registration off the editable seam. Edits replace the
// seam or its marks, and must never inherit an old plan for that id.
export function sheetNotchPlans(
  fixture: ShirtFixture,
  returns: ReadonlyMap<ShirtSeam, ShirtSeam> = new Map(),
  turns: ReadonlyMap<
    ShirtSeam,
    { edge: ShirtSeam; waist: ShirtSeam; cover: ShirtSeam }
  > = new Map(),
) {
  type Marks = NonNullable<ReturnType<typeof shirtConstructionFeatures>>['notches'];
  const plans = new Map<
    string,
    {
      seam: ShirtSeam;
      waist?: ShirtSeam;
      turn?: { waist: ShirtSeam; cover: ShirtSeam };
      a: Marks;
      b: Marks;
      tail?: { side: ShirtSide; marks: Marks };
      plan: NonNullable<ShirtSeam['notchPlan']>;
    }
  >();
  const rows = fixture.sheetLayers?.card?.seams ?? [];
  for (const seam of fixture.seams) {
    const row = rows.find((r) => r.seam_key === seam.id);
    if (
      !row ||
      row.status !== 'confirmed' ||
      row.stale ||
      row.review ||
      row.throughFold ||
      seam.stitchOn !== 'sewing' ||
      !seam.proportional ||
      seam.notchSections ||
      seam.zipper ||
      seam.plannedRatio !== undefined ||
      seam.sectionEase ||
      seam.equalLength ||
      seam.sideA.pieceId === seam.sideB.pieceId ||
      !seam.sideA.fitSewingSamples?.length ||
      !seam.sideB.fitSewingSamples?.length
    )
      continue;
    const a = shirtConstructionFeatures(fixture, seam.sideA.pieceId)?.notches;
    const b = shirtConstructionFeatures(fixture, seam.sideB.pieceId)?.notches;
    if (!a || !b) continue;
    if (seam.sideATail?.length || seam.sideBTail?.length) {
      if (!row.registerJoin) continue;
      // Only a single split opposite one continuous path. If there is
      // no second notch, require an explicit join reference in the card.
      const [x, y] = seamChains(seam);
      if (x.length + y.length !== 3 || new Set([...x, ...y].map((v) => v.pieceId)).size !== 3)
        continue;
      const side = (x[1] ?? y[1])!,
        marks = shirtConstructionFeatures(fixture, side.pieceId)?.notches;
      if (!side.fitSewingSamples?.length || !marks) continue;
      const paths = savedShirtPatternSeam(fixture, seamForNotchReview(seam), 'sewing');
      const split = x.length === 2 ? 'a' : 'b',
        single = split === 'a' ? 'b' : 'a';
      const other = paths[single].notches;
      if (other?.length !== 1 || other[0]!.matchKey || (paths[split].notches?.length ?? 0) > 1)
        continue;
      const mark = sewingNotchDistances(
        single,
        paths[single],
        single === 'b' && seam.direction === 'reversed',
      )?.[0];
      if (mark === undefined) continue;
      const plain = pairSewingPaths({
        ...paths,
        a: { spans: paths.a.spans },
        b: { spans: paths.b.spans },
        spacingMm: seamSpacingMm,
      });
      if (plain.status !== 'matched') continue;
      const join = plain.pairs.find(
        (p, i) => i && plain.pairs[i - 1]![split].spanIndex !== p[split].spanIndex,
      );
      if (!join) continue;
      const registerJoin = !paths[split].notches?.length;
      if (registerJoin) {
        if (
          !row.markReferences?.includes('join') ||
          Math.abs(join[single].arcMm - mark) > PATIMPORT.snapMm
        )
          continue;
      } else {
        const at = sewingNotchDistances(
          split,
          paths[split],
          split === 'b' && seam.direction === 'reversed',
        )?.[0];
        const remaining = (k: 'a' | 'b', at: number) =>
          plain.chainMetrics.lengthsM[k === 'a' ? 0 : 1] * 1000 - at;
        if (
          at === undefined ||
          Math.abs(at - join[split].arcMm) > 1e-6 ||
          !sameRunLen(mark, at) ||
          !sameRunLen(remaining(single, mark), remaining(split, at))
        )
          continue;
      }
      const pattern = pairSewingPaths({ ...paths, spacingMm: seamSpacingMm, registerJoin });
      if (
        pattern.status === 'matched' &&
        pattern.pairs.filter(
          (p) =>
            Math.abs(p[single].arcMm - mark) < 1e-6 &&
            Math.abs(p[split].arcMm - join[split].arcMm) < 1e-6,
        ).length === 2
      )
        plans.set(seam.id, {
          seam,
          a,
          b,
          tail: { side, marks },
          plan: { spacingMm: seamSpacingMm, pattern },
        });
      continue;
    }
    if (a.length < 2 || b.length < 2) continue;
    const saved = savedShirtPatternSeam(fixture, seamForNotchReview(seam), 'sewing');
    if ((saved.a.notches?.length ?? 0) < 2 || saved.a.notches?.length !== saved.b.notches?.length)
      continue;
    const pattern = pairSewingPaths({
      ...saved,
      spacingMm: seamSpacingMm,
      interpolateNotches: true,
    });
    if (pattern.status === 'matched' && pattern.interpolated)
      plans.set(seam.id, { seam, a, b, plan: { spacingMm: seamSpacingMm, pattern } });
  }
  for (const [cover, waist] of [...returns, ...[...turns].map(([s, t]) => [s, t.edge] as const)]) {
    const turn = turns.get(cover);
    const path = cover.sideA.fitSewingSamples;
    if (!path || (!turn && !seamChains(waist).flat().includes(cover.sideB)) || plans.has(waist.id))
      continue;
    const a = shirtConstructionFeatures(fixture, cover.sideA.pieceId)?.notches;
    const b = shirtConstructionFeatures(fixture, cover.sideB.pieceId)?.notches;
    if (!a || !b) continue;
    const facing = pairShirtPatternSeam(fixture, cover, seamSpacingMm);
    const belt = pairShirtPatternSeam(fixture, waist, seamSpacingMm);
    if (facing.status !== 'matched' || belt.status !== 'matched') continue;
    const pattern = sharedFacingGrid(path, facing, belt, !!turn);
    if (pattern)
      plans.set(cover.id, {
        seam: cover,
        waist,
        turn,
        a,
        b,
        plan: { spacingMm: seamSpacingMm, pattern },
      });
  }
  return plans;
}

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
  function sameWaist(source: ShirtSeam) {
    const choices = active.filter((s) => s.id === source.id);
    const seam = choices[0];
    if (
      choices.length !== 1 ||
      !seam ||
      !live.has(source.id) ||
      seam.direction !== source.direction ||
      seam.stitchOn !== 'sewing' ||
      !seam.proportional ||
      seam.notchSections ||
      seam.zipper ||
      seam.notchPlan ||
      seam.sectionEase ||
      seam.plannedRatio !== undefined ||
      seam.equalLength
    )
      return false;
    const original = seamChains(source);
    return seamChains(seam).every(
      (chain, i) =>
        chain.length === original[i]!.length && chain.every((side, j) => side === original[i]![j]),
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
    const registered = fixture.sheetLayers?.notchPlans?.get(join.id);
    if (
      registered &&
      (!registered.turn ||
        (sameWaist(registered.turn.waist) &&
          active.some(
            (s) =>
              s.id === registered.turn!.cover.id &&
              s.sideA === registered.turn!.cover.sideA &&
              s.sideB === registered.turn!.cover.sideB &&
              s.direction === registered.turn!.cover.direction,
          ))) &&
      (registered.waist ? sameWaist(registered.waist) : live.has(join.id)) &&
      registered.seam.sideA === join.sideA &&
      registered.seam.sideB === join.sideB &&
      registered.seam.direction === join.direction &&
      (registered.tail
        ? registered.seam.sideATail?.[0] === join.sideATail?.[0] &&
          registered.seam.sideBTail?.[0] === join.sideBTail?.[0] &&
          (join.sideATail?.length ?? 0) + (join.sideBTail?.length ?? 0) === 1 &&
          registered.tail.marks ===
            shirtConstructionFeatures(fixture, registered.tail.side.pieceId)?.notches
        : !join.sideATail?.length && !join.sideBTail?.length) &&
      join.stitchOn === 'sewing' &&
      join.proportional &&
      !join.notchSections &&
      !join.zipper &&
      !join.sectionEase &&
      join.plannedRatio === undefined &&
      !join.equalLength &&
      registered.a === shirtConstructionFeatures(fixture, join.sideA.pieceId)?.notches &&
      registered.b === shirtConstructionFeatures(fixture, join.sideB.pieceId)?.notches
    )
      return [{ ...join, notchPlan: registered.plan }];
    return sheetStitchIntervals(join);
  });
}
