import type { PieceSpec } from './types';

/** Can independently printed regions describe sizes of one cut piece? */
export function compatiblePrintedRegions(a: PieceSpec, b: PieceSpec): boolean {
  const coversSizes = (p: PieceSpec) =>
    p.printedSizeRange &&
    !p.ungraded &&
    p.sizes.length > 0 &&
    p.sizes.every((s) => s.rank >= p.printedSizeRange![0] && s.rank <= p.printedSizeRange![1]);
  if (!coversSizes(a) || !coversSizes(b)) return false;
  const [lo, hi] = a.printedSizeRange!;
  const [otherLo, otherHi] = b.printedSizeRange!;
  return (
    (hi < otherLo || otherHi < lo) &&
    a.seed !== b.seed &&
    a.identity === b.identity &&
    a.displayName === b.displayName &&
    a.nameOrigin === 'text' &&
    b.nameOrigin === 'text' &&
    a.code === b.code &&
    a.mods.join('_') === b.mods.join('_') &&
    a.variant === b.variant &&
    a.notchVariant === b.notchVariant &&
    a.pairHand === b.pairHand &&
    a.pairOf === b.pairOf &&
    a.unfoldedFold === b.unfoldedFold &&
    !!a.halfFold === !!b.halfFold &&
    a.piecesPerGarment === b.piecesPerGarment &&
    a.fused === b.fused &&
    a.allowance.meaning === b.allowance.meaning &&
    a.allowance.allowanceMm === b.allowance.allowanceMm &&
    a.allowance.origin === b.allowance.origin &&
    JSON.stringify(a.gradeIntended ?? []) === JSON.stringify(b.gradeIntended ?? []) &&
    a.sizes.every((x) =>
      b.sizes.every(
        (y) => x.sizeToken.toLowerCase() !== y.sizeToken.toLowerCase() && x.sizeId !== y.sizeId,
      ),
    )
  );
}
