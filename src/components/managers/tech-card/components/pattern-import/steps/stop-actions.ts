// Every stop of the wizard and what the operator can do on it, from the card the stop opens.
// A stop with no action is a dead end: the operator cannot pass the file (operator-closing plan,
// stage 2). The cards render their buttons from these lists, so a test on a list is a test on the
// card.
import type { SeedId } from 'lib/pattern-import/types';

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

export type Stop = { kind: 'cutlist'; pieces: readonly { seed: SeedId; unfolded: boolean }[] };

export function stopActions(stop: Stop): readonly { kind: string }[] {
  switch (stop.kind) {
    case 'cutlist':
      return cutlistActions(stop.pieces);
  }
}
