// Every stop of the wizard and what the operator can do on it, from the card the stop opens.
// A stop with no action is a dead end: the operator cannot pass the file (operator-closing plan,
// stage 2). The cards render their buttons from these lists, so a test on a list is a test on the
// card.
import { hasCut } from 'lib/pattern-import/pieces/operator-cut';
import type { FoldMiss, PieceFamily, SeedId } from 'lib/pattern-import/types';

/** The cutting list names pieces cut on fold that no piece is marked as. */
export type CutlistAction =
  /** This piece is cut on fold: the same tick as `unfold` in the pieces table. */
  | { kind: 'unfold'; seed: SeedId; on: boolean }
  /** The list is right as it is (e.g. the fold is not on this sheet). */
  | { kind: 'list-right' };

export function cutlistActions(
  pieces: readonly { seed: SeedId; unfolded: boolean }[],
): CutlistAction[] {
  return [
    ...pieces.map((p) => ({ kind: 'unfold' as const, seed: p.seed, on: p.unfolded })),
    { kind: 'list-right' },
  ];
}

/** The fold the operator picked does not unfold (`FoldMiss`). */
export type FoldMissAction =
  /** Click another edge on the piece. */
  | { kind: 'pick-again' }
  /** The outline is the whole piece, cut as drawn. */
  | { kind: 'not-fold' }
  /**
   * Unfold across the pick although the 'run' check refuses it: only when that guess is the one
   * refusal and every size unfolds to a simple outline (never for a self-crossing unfold).
   */
  | { kind: 'unfold-anyway'; sizes: readonly string[] };

export function foldMissActions(m: Pick<FoldMiss, 'overrule'>): FoldMissAction[] {
  return [
    { kind: 'pick-again' },
    { kind: 'not-fold' },
    ...(m.overrule?.kind === 'run'
      ? [{ kind: 'unfold-anyway' as const, sizes: m.overrule.sizes }]
      : []),
  ];
}

export type Stop =
  | { kind: 'cutlist'; pieces: readonly { seed: SeedId; unfolded: boolean }[] }
  | { kind: 'fold-miss'; miss: Pick<FoldMiss, 'overrule'> };

export function stopActions(stop: Stop): readonly { kind: string }[] {
  switch (stop.kind) {
    case 'cutlist':
      return cutlistActions(stop.pieces);
    case 'fold-miss':
      return foldMissActions(stop.miss);
  }
}

/**
 * The pieces the details step lists (its table, its questions, the cutting-list card): every family
 * but a scrap — a region with a 'tiny' size that has no cut. A size the operator rescued (a 'tiny'
 * fill with a confirmed outline) is a cut, so its piece stays listed.
 */
export function detailsFamilies<F extends Pick<PieceFamily, 'candidates'>>(
  families: readonly F[],
): F[] {
  return families.filter((f) => f.candidates.every((c) => c.outcome !== 'tiny' || hasCut(c)));
}
