import { dist, pathOf } from 'lib/grade-map/geom';
import { sameRunLen } from 'lib/seams/resolve';
import type { ShirtSeam, ShirtSide } from './fixture';
import { seamChains } from './seam-chain';
import { sheetStitchIntervals, type RunEnds } from './sheet-walk';

type End = { pieceId: string; at: { x: number; y: number } };
type Ends = readonly [End, End];

function ends(side: readonly ShirtSide[]): Ends {
  function at(part: ShirtSide, start: boolean) {
    const path = part.fitSewingSamples ?? part.samples;
    return {
      pieceId: part.pieceId,
      at: path[start !== !!part.walkBackward ? 0 : path.length - 1]!,
    };
  }
  return [at(side[0]!, true), at(side.at(-1)!, false)];
}

// At the final join the lining unit is turned against the shell. Its
// click order alone cannot distinguish the two ends of a perimeter.
// Match known front and back ends, then follow corners already sewn
// to those panels. Do not orient a loop or a free edge by proximity.
export function orientUnitJoins(
  seams: readonly ShirtSeam[],
  steps: ReadonlyMap<string, number>,
  mounts: ReadonlyMap<string, { back: boolean }>,
  partial = new Map<ShirtSide, RunEnds>(),
) {
  if (!steps.size) return seams;
  const aligned = new Map<string, ShirtSeam>();
  const corners: [End, End, number][] = [];
  const paired = new Map<number, [string, string][]>();
  const facing = new Map<number, boolean>();
  const pending: ShirtSeam[] = [];
  function record(s: ShirtSeam, same: boolean) {
    const direction = same ? 'same' : 'reversed';
    if (s.direction !== direction) aligned.set(s.id, { ...s, direction });
  }
  for (const seam of seams) {
    const step = steps.get(seam.id);
    const [aa, bb] = seamChains(seam);
    const a = ends(aa),
      b = ends(bb);
    if (step === undefined) {
      const mate = seam.direction === 'same' ? b : [b[1], b[0]];
      corners.push([a[0], mate[0]!, seam.operationNumber], [a[1], mate[1]!, seam.operationNumber]);
      continue;
    }
    const through = (side: Ends) => {
      const first = mounts.get(side[0].pieceId)?.back,
        last = mounts.get(side[1].pieceId)?.back;
      return first !== undefined && last !== undefined && first !== last ? first : undefined;
    };
    const x = through(a),
      y = through(b);
    if (x === undefined || y === undefined) {
      pending.push(seam);
      continue;
    }
    const same = x === y;
    facing.set(step, same && facing.get(step) !== false);
    record(seam, same);
    const links = paired.get(step) ?? [];
    for (const i of [0, 1]) links.push([a[i]!.pieceId, b[same ? i : 1 - i]!.pieceId]);
    paired.set(step, links);
  }
  const matches = (a: End, b: End) => a.pieceId === b.pieceId && dist(a.at, b.at) < 1e-4;
  function previous(end: End, operation: number) {
    const panels = new Set<string>();
    for (const [a, b, order] of corners) {
      if (order >= operation) continue;
      if (matches(a, end)) panels.add(b.pieceId);
      if (matches(b, end)) panels.add(a.pieceId);
    }
    return panels.size === 1 ? [...panels][0] : undefined;
  }
  for (const seam of pending) {
    const links = paired.get(steps.get(seam.id)!);
    if (!links) continue;
    const intervals = facing.get(steps.get(seam.id)!) && registeredIntervals(seam, partial);
    if (intervals) {
      aligned.set(seam.id, intervals);
      continue;
    }
    const [aa, bb] = seamChains(seam);
    const previousPanels = (chain: readonly ShirtSide[]) =>
      ends(chain).map((p) => previous(p, seam.operationNumber));
    const a = previousPanels(aa),
      b = previousPanels(bb);
    const linked = (i: number, j: number) =>
      links.some(([x, y]) => (a[i] === x && b[j] === y) || (a[i] === y && b[j] === x));
    const same = linked(0, 0) && linked(1, 1);
    const reversed = linked(0, 1) && linked(1, 0);
    if (same !== reversed) record(seam, same);
  }
  return aligned.size ? seams.map((s) => aligned.get(s.id) ?? s) : seams;
}

// A closed seam may be selected from the middle. If its two sides are
// trimmed at both ends, the cuts provide the start and end for each
// independent interval. Preserve the order of the intervals already
// paired by the card, and keep every span in its own material direction.
export function registeredIntervals(seam: ShirtSeam, partial: ReadonlyMap<ShirtSide, RunEnds>) {
  if (seam.direction !== 'reversed') return;
  const intervals = sheetStitchIntervals(seam);
  if (intervals.length === 1) return;
  const length = (s: ShirtSide) => pathOf(s.fitSewingSamples ?? s.samples, false)?.total ?? 0;
  function startAtCut(chain: readonly ShirtSide[]) {
    const starts = chain.filter((s) => partial.get(s)?.from);
    const ends = chain.filter((s) => partial.get(s)?.to);
    if (starts.length !== 1 || ends.length !== 1) return;
    const i = chain.indexOf(starts[0]!);
    const ordered = [...chain.slice(i), ...chain.slice(0, i)];
    return ordered.at(-1) === ends[0] ? ordered : undefined;
  }
  const left: ShirtSide[] = [],
    right: ShirtSide[] = [];
  for (const pair of intervals) {
    const [a, b] = seamChains(pair).map(startAtCut);
    if (
      !a ||
      !b ||
      a.length < 2 ||
      b.length < 2 ||
      !sameRunLen(length(a[0]!), length(b[0]!)) ||
      !sameRunLen(length(a.at(-1)!), length(b.at(-1)!))
    )
      return;
    left.push(...a);
    right.push(...b);
  }
  const [sideA, ...sideATail] = left,
    [sideB, ...sideBTail] = right;
  return { ...seam, direction: 'same' as const, sideA, sideB, sideATail, sideBTail };
}
