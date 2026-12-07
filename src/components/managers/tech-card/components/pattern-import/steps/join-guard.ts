// b9 (Leah 7 Dec): a join the program answered by itself («skip — decide for me», the autopilot)
// must not open sizes that were closed — that is silent damage. Such joins are taken back and the
// question is asked again; a join the operator chose by hand stays (with its message and undo).
import type { PieceFamily } from 'lib/pattern-import/types';

/** Closed sizes per piece. */
export function closedBySeed(families: readonly PieceFamily[] | undefined): Map<number, number> {
  return new Map(
    (families ?? []).map((f) => [
      f.seed,
      f.candidates.filter((c) => c.outcome === 'closed').length,
    ]),
  );
}

/** The program's own joins after which their piece has fewer closed sizes: host, part, sizes lost. */
export function joinsThatOpened(
  joins: readonly { host: number; part: number }[],
  before: Map<number, number>,
  after: Map<number, number>,
): { host: number; part: number; opened: number }[] {
  return joins.flatMap((j) => {
    const opened = (before.get(j.host) ?? 0) - (after.get(j.host) ?? 0);
    return opened > 0 ? [{ ...j, opened }] : [];
  });
}
