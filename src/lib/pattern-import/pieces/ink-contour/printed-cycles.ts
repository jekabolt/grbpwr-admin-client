import { srcKey } from '../../clean';
import type { PathSource, PtMm } from '../../types';
import { dist } from '../grade/vec';
import type { PrintedSpan } from './printed-spans';

/** Follow turns by both ends of their original, visible size paths. Paths that touch in sheet
 * coordinates remain distinct. A turn that ends on a different PDF path cannot close the cycle. */
export function printedCycles(spans: readonly PrintedSpan[]) {
  type End = { path: string; tip: PtMm; side: PtMm[] };
  type Turn = { ends: [End, End]; points: PtMm[]; refs: PathSource[]; ops: number[] };
  const attached = new Map<string, Turn[]>();
  const turns: Turn[] = [];
  for (const span of spans) {
    const sides = span.sides?.();
    if (!span.anchors || !sides) continue;
    const end = (i: 0 | 1): End => ({
      path: srcKey(span.anchors![i]),
      tip: sides[i][0],
      side: sides[i],
    });
    const ends: [End, End] = [end(0), end(1)];
    // The span starts and ends inside the two anchors. Keep just the turn between their tips.
    const lo = span.points.findIndex((p) => dist(p, ends[0].tip) < 1e-7);
    const hi = span.points.findLastIndex((p) => dist(p, ends[1].tip) < 1e-7);
    if (lo < 0 || hi <= lo || ends[0].path === ends[1].path) continue;
    const turn = {
      ends,
      points: span.points.slice(lo, hi + 1),
      refs: span.sources ?? span.anchors,
      ops: span.ops,
    };
    for (const e of ends) {
      const connected = attached.get(e.path) ?? [];
      connected.push(turn);
      attached.set(e.path, connected);
    }
    turns.push(turn);
  }
  const done = new Set<Turn>();
  const cycles: { legs: PtMm[][]; sources: PathSource[]; turns: number[][] }[] = [];
  for (const first of turns) {
    if (done.has(first)) continue;
    let current = first,
      direction: 0 | 1 = 0;
    const legs: PtMm[][] = [],
      sources: PathSource[] = [],
      ops: number[][] = [];
    while (!done.has(current)) {
      done.add(current);
      const exit: End = current.ends[direction === 0 ? 1 : 0];
      legs.push(direction === 0 ? current.points : current.points.slice().reverse(), exit.side);
      sources.push(...current.refs);
      ops.push(current.ops);
      const connected: Turn[] = attached.get(exit.path)!;
      if (connected.length !== 2) break;
      const next: Turn | undefined = connected.find((t) => t !== current);
      if (!next) break;
      direction = next.ends[0].path === exit.path ? 0 : 1;
      if (dist(exit.side.at(-1)!, next.ends[direction].tip) > 1e-7) break;
      if (next === first && direction === 0 && sources.length >= 2) {
        cycles.push({ legs, sources, turns: ops });
        break;
      }
      current = next;
    }
  }
  return cycles;
}
