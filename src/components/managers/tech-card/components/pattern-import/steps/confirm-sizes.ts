// Check by size (b9, 7 Dec — check-built-outlines-mockup.html): «Yes — confirm size N» records the
// same CheckConfirmation the piece's button did, restricted to the blocks of that size and laid onto
// the piece's earlier one (the session keeps one confirmation per piece). The gate sees per block
// exactly what the piece's confirmation gave it: every size confirmed = the piece confirmed, no
// more. A size whose cut changed is asked again alone: its blocks come back in the piece's row.
import type { CheckConfirmation, GatePlace } from 'lib/pattern-import/types';
import { confirmationOf, type PieceToConfirm } from 'lib/pattern-import/gate/confirm';

/** The piece's confirmation with `sizes` confirmed on top of `prev` (null = none before). */
export function confirmSizes(
  row: PieceToConfirm,
  prev: CheckConfirmation | null | undefined,
  sizeOf: (block: string) => string,
  sizes: readonly string[],
  at: Date,
  seen: (place: GatePlace) => boolean = () => false,
): CheckConfirmation {
  const want = new Set(sizes);
  const mine = (b: string) => want.has(sizeOf(b));
  const part: PieceToConfirm = {
    identity: row.identity,
    checks: [],
    blocks: row.blocks.filter((b) => mine(b.block)),
    items: row.items.filter((x) => mine(x.block)),
  };
  for (const x of part.items) if (!part.checks.includes(x.check)) part.checks.push(x.check);
  const now = confirmationOf(part, at, seen);
  // what the row asks again (a changed cut) leaves the earlier record: only its new print counts
  const asked = new Set(row.blocks.map((b) => b.block));
  const kept = (b: string) => !asked.has(b) && !mine(b);
  const base = prev ?? null;
  const time = at.toISOString();
  return {
    identity: row.identity,
    checks: [...new Set([...(base?.checks ?? []), ...now.checks])],
    blocks: [...(base?.blocks ?? []).filter((b) => kept(b.block)), ...now.blocks],
    places: [...(base?.places ?? []).filter((p) => kept(p.block)), ...now.places],
    blockItems: [...(base?.blockItems ?? []).filter((b) => kept(b.block)), ...now.blockItems],
    at: time,
    sizes: [
      ...(base?.sizes ?? []).filter((z) => !want.has(z.size) && z.blocks.every(kept)),
      ...sizes.map((size) => ({
        size,
        blocks: [...new Set(now.blocks.map((b) => b.block).filter((b) => sizeOf(b) === size))],
        at: time,
      })),
    ],
  };
}

/** The piece's confirmation with one size taken back (its blocks, places and record). */
export function unconfirmSize(
  prev: CheckConfirmation,
  sizeOf: (block: string) => string,
  size: string,
  at: Date,
): CheckConfirmation {
  const off = (b: string) => sizeOf(b) === size;
  return {
    ...prev,
    blocks: prev.blocks.filter((b) => !off(b.block)),
    places: prev.places.filter((p) => !off(p.block)),
    blockItems: prev.blockItems.filter((b) => !off(b.block)),
    at: at.toISOString(),
    sizes: (prev.sizes ?? []).filter((z) => z.size !== size),
  };
}
