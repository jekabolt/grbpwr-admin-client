import type { PieceFamily, Sheet, SizeRun } from '../types';
import { bboxOf, pointInPoly } from './geom';
import { isMonotone } from './fill';

/** Associate an explicit size inscription with the one region containing it. */
export function scopePrintedSizes(
  families: PieceFamily[],
  sheet: Pick<Sheet, 'texts'>,
  run: SizeRun,
  sourceLabels: ReadonlyMap<string, string>,
): PieceFamily[] {
  const ranks = new Map(run.sizes.map((s) => [s.label.toUpperCase(), s.rank]));
  for (const [source, label] of sourceLabels) {
    const rank = ranks.get(label.toUpperCase());
    if (rank !== undefined) ranks.set(source.toUpperCase(), rank);
  }
  const claims = sheet.texts.flatMap((t) => {
    if (t.background) return [];
    const match = /^(?:ladies\s+)?sizes?\s+([\w/]+)(?:(?:\s+to\s+|\s*[-–—]\s*)([\w/]+))?$/i.exec(
      t.text.trim(),
    );
    if (!match) return [];
    const lo = ranks.get(match[1].toUpperCase());
    const hi = ranks.get((match[2] ?? match[1]).toUpperCase());
    const box = t.bbox;
    return [{ lo, hi, at: { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 } }];
  });
  if (!claims.length) return families;
  const observed = families.map((f) =>
    f.candidates
      .filter((c) => c.outcome === 'closed' && c.guard?.status === 'ready' && c.outer.length >= 3)
      .map((c) => ({ ring: c.outer, box: bboxOf(c.outer) })),
  );
  const scopes = new Map<number, { lo: number; hi: number }>();
  const ambiguous = new Set<number>();
  for (const { lo, hi, at } of claims) {
    const owners = observed.flatMap((rings, i) =>
      rings.some(
        ({ box, ring }) =>
          at.x >= box.minX &&
          at.x <= box.maxX &&
          at.y >= box.minY &&
          at.y <= box.maxY &&
          pointInPoly(at, ring),
      )
        ? [i]
        : [],
    );
    for (const i of owners) {
      const prior = scopes.get(i);
      if (
        owners.length !== 1 ||
        lo === undefined ||
        hi === undefined ||
        hi < lo ||
        (prior && (prior.lo !== lo || prior.hi !== hi))
      )
        ambiguous.add(i);
      else scopes.set(i, { lo, hi });
    }
  }
  return families.map((f, i) => {
    const scope = scopes.get(i);
    if (!scope || ambiguous.has(i)) return f;
    const inside = (rank: number) => rank >= scope.lo && rank <= scope.hi;
    if (
      f.candidates.some(
        (c) =>
          !inside(c.rank) && (c.guard?.status === 'ready' || c.adjacentGrade || c.operatorCorner),
      )
    )
      return f;
    const candidates = f.candidates.filter((c) => inside(c.rank));
    return candidates.length && candidates.length < f.candidates.length
      ? {
          ...f,
          candidates,
          printedSizeRange: [scope.lo, scope.hi],
          monotone: isMonotone(candidates),
        }
      : f;
  });
}
