// The check step's «not checked against the print» lines: the two hands of one piece with the same
// sizes are one line («· L and R»), not the same words twice (b9, 7 Dec, item C).
export const sideOf = (identity: string | null): 'L' | 'R' | null => {
  const m = identity?.match(/_([LR])$/);
  return m ? (m[1] as 'L' | 'R') : null;
};

export function notCheckedRows(
  rows: readonly { what: string; side: 'L' | 'R' | null; sizes: string[] }[],
): { key: string; what: string; sides: string | null; sizes: string[] }[] {
  const out = new Map<string, { what: string; sides: Set<string>; sizes: string[] }>();
  for (const r of rows) {
    const key = `${r.what}|${r.sizes.join(',')}`;
    const got = out.get(key) ?? { what: r.what, sides: new Set<string>(), sizes: r.sizes };
    if (r.side) got.sides.add(r.side);
    out.set(key, got);
  }
  return [...out].map(([key, g]) => ({
    key,
    what: g.what,
    sides: g.sides.size === 2 ? 'L and R' : g.sides.size === 1 ? [...g.sides][0] : null,
    sizes: g.sizes,
  }));
}
