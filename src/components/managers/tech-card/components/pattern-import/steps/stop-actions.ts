// Every stop of the wizard and what the operator can do on it, from the card the stop opens.
// A stop with no action is a dead end: the operator cannot pass the file (operator-closing plan,
// stage 2). The cards render their buttons from these lists, so a test on a list is a test on the
// card.
import { absentSizeEdit, type AbsentSizeEdit } from 'lib/pattern-import/pieces/absent-size';
import { waitsForOperator } from 'lib/pattern-import/pieces/accept-outline';
import { hasCut } from 'lib/pattern-import/pieces/operator-cut';
import { GRAIN_OUTSIDE } from 'lib/pattern-import/types';
import type {
  FoldMiss,
  GateCheck,
  OffsetBlock,
  PieceCandidate,
  PieceFamily,
  PtMm,
  SeedId,
} from 'lib/pattern-import/types';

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

/**
 * STAGE 5: a soft check left to confirm — one action per piece it names (the check step's piece row
 * and its one button). An unconditional check or a fact never has one.
 */
export type ConfirmAction = { kind: 'confirm'; identity: string };

export function confirmActions(
  c: Pick<GateCheck, 'id' | 'toConfirm'>,
  identityOf: (block: string) => string,
): ConfirmAction[] {
  const ids = [...new Set((c.toConfirm ?? []).map((b) => identityOf(b.block)))];
  return ids.map((identity) => ({ kind: 'confirm', identity }));
}

/** A failed check whose answer is on the details step: the step opens on the piece it names. */
export type CheckFixAction =
  /** G5: the grainline leaves this size's cut — draw it again on the piece (two clicks). */
  | { kind: 'draw-grain'; seed: SeedId }
  /** Any other details answer (a notch, the fold, a name): the piece selected, its actions shown. */
  | {
      kind: 'open-piece';
      seed: SeedId;
      readback?: import('lib/pattern-import/types').NotchReadback;
    };

/** One action per piece the check names, in block order; `seedOf` maps a block to its piece. */
export function checkFixActions(
  c: Pick<GateCheck, 'id' | 'blocks' | 'places' | 'notchReadbacks'>,
  seedOf: (block: string) => SeedId | null | undefined,
): CheckFixAction[] {
  const out: CheckFixAction[] = [];
  for (const block of c.blocks) {
    const seed = seedOf(block);
    if (seed == null || out.some((a) => a.seed === seed)) continue;
    const grain =
      c.id === 'G5-features' &&
      c.places?.some((p) => p.block === block && p.what === GRAIN_OUTSIDE);
    const readback = c.notchReadbacks?.[block];
    out.push(
      grain
        ? { kind: 'draw-grain', seed }
        : { kind: 'open-piece', seed, ...(readback && { readback }) },
    );
  }
  return out;
}

/**
 * Stage 2 item 4: an allowance offset that cannot be written (meaning step) — a seam with a loop or
 * a self-crossing, or a derived cut off its parallel. Never «confirm»: such a line does not go to
 * the file under any mark. The outline is fixed at the worst place, or the size leaves the piece.
 */
export type OffsetBlockAction =
  /** The pieces step, the pair selected, the view on the worst place (the corner tools). */
  | { kind: 'fix-outline'; seed: SeedId; rank: number; at?: PtMm }
  /** The size leaves this piece's cut (its cut is read, its offset is not writable). */
  | { kind: 'not-in-piece'; edit: AbsentSizeEdit };

export function offsetBlockActions(
  b: { seed: SeedId; offset?: OffsetBlock },
  c: PieceCandidate | undefined,
): OffsetBlockAction[] {
  if (!b.offset) return [];
  const edit = c ? absentSizeEdit(c, 'not-in-piece', true) : undefined;
  return [
    {
      kind: 'fix-outline',
      seed: b.seed,
      rank: b.offset.rank,
      ...(b.offset.at ? { at: b.offset.at } : {}),
    },
    ...(edit ? [{ kind: 'not-in-piece' as const, edit }] : []),
  ];
}

export type Stop =
  | { kind: 'cutlist'; pieces: readonly { seed: SeedId; unfolded: boolean }[] }
  | {
      kind: 'offset';
      blocked: { seed: SeedId; offset?: OffsetBlock };
      candidate: PieceCandidate | undefined;
    }
  | { kind: 'fold-miss'; miss: Pick<FoldMiss, 'overrule'> }
  | {
      kind: 'check';
      check: Pick<GateCheck, 'id' | 'blocks' | 'places' | 'toConfirm'>;
      seedOf: (block: string) => SeedId | null | undefined;
      /** STAGE 5: the piece a block is cut for (absent = the block name before its size). */
      identityOf?: (block: string) => string;
    };

export function stopActions(stop: Stop): readonly { kind: string }[] {
  switch (stop.kind) {
    case 'cutlist':
      return cutlistActions(stop.pieces);
    case 'fold-miss':
      return foldMissActions(stop.miss);
    case 'offset':
      return offsetBlockActions(stop.blocked, stop.candidate);
    case 'check':
      return [
        ...confirmActions(stop.check, stop.identityOf ?? identityOfBlock),
        ...checkFixActions(stop.check, stop.seedOf),
      ];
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

/** A block's piece by its name: the identity before the last `_` (BP_6-8 → BP). */
export const identityOfBlock = (block: string) => block.replace(/_[^_]*$/, '');

/**
 * «use N pieces» on the pieces step: the regions none of whose sizes waits for the operator — a
 * size the operator confirmed or one derived from its neighbours counts, a held fill does not
 * (the same answer as the step's blocker, `waitsForOperator`).
 */
export function piecesToUse(
  families: readonly Pick<PieceFamily, 'candidates' | 'sharedOutline'>[],
): number {
  return families.filter((f) => f.candidates.every((c) => !waitsForOperator(c, f))).length;
}
