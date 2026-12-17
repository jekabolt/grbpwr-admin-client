import { dist, pathOf } from 'lib/grade-map/geom';
import { rotatePt } from 'lib/pom/upright';
import { sameRunLen } from 'lib/seams/resolve';
import type { ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { seamChains } from './seam-chain';

type End = { piece: string; at: ShirtPoint };
type Span = { part: ShirtSide; from: End; to: End };
export type RunEnds = { from?: ShirtPoint; to?: ShirtPoint };
const endpointToleranceMm = 1e-4;

// DXF exports can round the two copies of a symmetric run differently.
// When both sides switch to independent panels at the same station,
// interpolate each interval separately. Otherwise two very close ticks
// make a stitch across the whole garment. Keep one editable operation.
export function sheetStitchIntervals(seam: ShirtSeam): ShirtSeam[] {
  if (
    !seam.proportional ||
    !seam.sideATail?.length ||
    !seam.sideBTail?.length ||
    seam.sectionEase ||
    seam.zipper ||
    seam.notchSections
  )
    return [seam];
  const [a, sideB] = seamChains(seam);
  const reverse = seam.direction === 'reversed';
  const b = reverse ? [...sideB].reverse() : sideB;
  function breaks(chain: readonly ShirtSide[]) {
    const arcs = chain.map((side) =>
      side.fitSewingSamples ? pathOf(side.fitSewingSamples, false)?.total ?? 0 : 0,
    );
    if (arcs.some((mm) => !(mm > 0))) return;
    const total = arcs.reduce((sum, mm) => sum + mm, 0);
    const last = new Map(chain.map((side, i) => [side.pieceId, i]));
    let through = 0;
    let length = 0;
    const ends = [];
    for (let i = 1; i < chain.length; i++) {
      length += arcs[i - 1]!;
      through = Math.max(through, last.get(chain[i - 1]!.pieceId)!);
      if (through < i) ends.push({ i, at: length / total });
    }
    return { ends, total };
  }
  const x = breaks(a),
    y = breaks(b);
  if (!x || !y) return [seam];
  const result: ShirtSeam[] = [];
  let fromA = 0,
    fromB = 0;
  function append(toA: number, toB: number, id: string) {
    const [sideA, ...tailA] = a.slice(fromA, toA);
    const mate = b.slice(fromB, toB);
    const [sideB, ...tailB] = reverse ? mate.reverse() : mate;
    result.push({
      ...seam,
      id,
      intervalOf: seam.id,
      sideA,
      sideB,
      sideATail: tailA.length ? tailA : undefined,
      sideBTail: tailB.length ? tailB : undefined,
    });
    fromA = toA;
    fromB = toB;
  }
  for (const end of x.ends) {
    const mate = y.ends.find(
      (q) =>
        q.i > fromB && Math.abs(q.at - end.at) * Math.max(x.total, y.total) < endpointToleranceMm,
    );
    if (mate) append(end.i, mate.i, seam.id + '-interval-' + end.i);
  }
  if (!result.length) return [seam];
  // Retain the source id at the end so that an after-seam guide follows
  // the complete operation, including all of its intervals.
  append(a.length, b.length, seam.id);
  return result;
}

// The card keeps runs in click order. To walk a composite side, consecutive
// runs must meet on the sewing line, possibly through an earlier seam.
// No new stitches or inferred pairs between disconnected pieces.
export function walkSheetSeams(
  seams: readonly ShirtSeam[],
  partial = new Map<ShirtSide, RunEnds>(),
  upright: ReadonlyMap<string, number> = new Map(),
) {
  const points = new Map<string, End[]>();
  const parents = new Map<End, End>();
  const junctions = new Map<End, End[]>();
  const cutBack = new Map<End, End>();
  function root(p: End): End {
    let node = p;
    while (parents.has(node)) node = parents.get(node)!;
    if (p !== node) parents.set(p, node);
    return node;
  }
  function join(a: End, b: End) {
    const x = root(a),
      y = root(b);
    if (x === y) return;
    parents.set(y, x);
    junctions.set(x, [...(junctions.get(x) ?? [x]), ...(junctions.get(y) ?? [y])]);
    junctions.delete(y);
  }
  function endpoint(piece: string, at: ShirtPoint) {
    const row = points.get(piece) ?? [];
    const end = row.find((p) => dist(at, p.at) < endpointToleranceMm);
    if (end) return end;
    const p = { piece, at };
    row.push(p);
    points.set(piece, row);
    return p;
  }
  function span(part: ShirtSide): Span {
    const path = part.fitSewingSamples ?? part.samples;
    const a = endpoint(part.pieceId, path[0]!);
    const b = endpoint(part.pieceId, path.at(-1)!);
    return { part, from: part.walkBackward ? b : a, to: part.walkBackward ? a : b };
  }
  function gap(a: End, b: End, trimmed = false) {
    const x = root(a),
      y = root(b);
    if (x === y) return 0;
    let best = Infinity;
    for (const p of junctions.get(x) ?? [x]) {
      for (const q of junctions.get(y) ?? [y]) {
        if (p.piece !== q.piece) continue;
        if (trimmed && (cutBack.get(p) === q || cutBack.get(q) === p)) return 0;
        best = Math.min(best, dist(p.at, q.at));
      }
    }
    return best;
  }
  // A click sequence can traverse several assembled panels from
  // last to first. Reverse the sequence only if every panel is
  // accounted for by a previous junction, all pointing one way.
  function reverseWalk(parts: Span[]) {
    if (parts.length < 3) return;
    const visited = new Set<number>();
    for (let i = 1; i < parts.length; i++) {
      const p = parts[i - 1]!,
        q = parts[i]!;
      if (root(p.to) === root(q.from)) return;
      if (root(p.from) === root(q.to)) {
        visited.add(i - 1);
        visited.add(i);
      }
    }
    if (visited.size === parts.length) return [...parts].reverse();
  }
  // Two separate joins may also have been selected together. When
  // their first complete pair is present as a single operation too,
  // align that pair at the same end. The other interval must match
  // exactly, including its length. Neither operation is removed.
  function pairedWalk(seam: ShirtSeam, a: Span[], b: Span[]) {
    if (
      seam.direction !== 'reversed' ||
      a.length !== 2 ||
      b.length !== 2 ||
      a[0]!.from.piece === a[1]!.from.piece ||
      b[0]!.from.piece === b[1]!.from.piece
    )
      return b;
    const length = (p: Span) =>
      pathOf(p.part.fitSewingSamples ?? p.part.samples, false)?.total ?? 0;
    const equal = (p: Span, q: Span) => Math.abs(length(p) - length(q)) < endpointToleranceMm;
    if (!equal(a[0]!, b[0]!) || !equal(a[1]!, b[1]!) || equal(a[0]!, b[1]!)) return b;
    const matches = (p: Span, q: Span) => p.from === q.from && p.to === q.to && equal(p, q);
    const registered = seams.some((other) => {
      if (other.sideATail || other.sideBTail || other.direction !== seam.direction) return false;
      const x = span(other.sideA),
        y = span(other.sideB);
      return (matches(x, a[0]!) && matches(y, b[0]!)) || (matches(y, a[0]!) && matches(x, b[0]!));
    });
    return registered ? [...b].reverse() : b;
  }
  // A panel can be sewn onto an opening before its free edge is
  // walked as part of a longer join. Its direction is fixed by the
  // two different, already stitched corners on the neighbouring runs.
  function bridge(parts: Span[]) {
    let changed = false;
    const out = parts.map((p, i) => {
      const first = parts[i - 1]?.to,
        last = parts[i + 1]?.from;
      if (
        !first ||
        !last ||
        first.piece !== last.piece ||
        p.from.piece === first.piece ||
        root(first) === root(last) ||
        root(first) !== root(p.to) ||
        root(last) !== root(p.from)
      )
        return p;
      const part: ShirtSide = { ...p.part, walkBackward: p.part.walkBackward ? undefined : true };
      const cuts = partial.get(p.part);
      if (cuts) partial.set(part, { from: cuts.to, to: cuts.from });
      changed = true;
      return { part, from: p.to, to: p.from };
    });
    return changed ? out : parts;
  }
  function continuous(parts: Span[], missing = 0, trimmed = false): Span[] | undefined {
    const meet = (a: End, b: End) => {
      const d = gap(a, b, trimmed);
      return Number.isFinite(d) && (sameRunLen(d, 0) || (missing > 0 && sameRunLen(d, missing)));
    };
    if (parts.length < 2 || parts.every((p, i) => !i || meet(parts[i - 1]!.to, p.from)))
      return parts;
    const next = new Map<Span, Span>();
    const previous = new Set<Span>();
    for (const p of parts) {
      const links = parts.filter((q) => q !== p && meet(p.to, q.from));
      if (links.length > 1 || (links[0] && previous.has(links[0]))) return;
      if (links[0]) {
        previous.add(links[0]);
        next.set(p, links[0]);
      }
    }
    const open = parts.filter((p) => !previous.has(p));
    if (open.length > 1) return;
    // Keep the indicated first run when the side forms a closed ring.
    const ordered: Span[] = [];
    let p: Span | undefined = open[0] ?? parts[0];
    while (p && !ordered.includes(p)) {
      ordered.push(p);
      p = next.get(p);
    }
    if (ordered.length !== parts.length) return;
    if (missing > 0) {
      const total = ordered.slice(1).reduce((sum, s, i) => sum + gap(ordered[i]!.to, s.from), 0);
      if (!sameRunLen(total, missing)) return;
    }
    return ordered;
  }
  // A pair of closed runs has no intrinsic first click. If both rings
  // have one upper junction (the adjoining spans rise into it from
  // either side), pair those junctions, also for mirrored panels. No
  // cyclic shift is justified for an open or ambiguous walk.
  function crown(parts: Span[]) {
    if (parts.length < 2) return;
    let start: number | undefined;
    function rise(p: Span) {
      const v = p.to.at,
        u = p.from.at;
      return rotatePt([v.x - u.x, v.y - u.y], upright.get(p.from.piece) ?? 0, [0, 0])[1];
    }
    for (let i = 0; i < parts.length; i++) {
      const p = parts[(i + parts.length - 1) % parts.length]!,
        q = parts[i]!;
      const d = gap(p.to, q.from);
      if (!Number.isFinite(d) || !sameRunLen(d, 0)) return;
      if (p.to.piece === q.from.piece || rise(p) <= 0 || rise(q) >= 0) continue;
      if (sameRunLen(rise(p), 0) || sameRunLen(-rise(q), 0) || start !== undefined) return;
      start = i;
    }
    if (start !== undefined) return [...parts.slice(start), ...parts.slice(0, start)];
  }
  return seams.map((seam) => {
    const sides = seamChains(seam);
    const lengths = sides.map((parts) =>
      parts.reduce(
        (sum, part) =>
          sum + (pathOf(part.fitSewingSamples ?? part.samples, false)?.total ?? part.lengthMm),
        0,
      ),
    );
    const [left, right] = sides.map((parts, i) => {
      const runs = bridge(parts.map(span));
      // An omitted interval at a junction can still establish order if
      // it accounts for the exact length difference. Do not sew the gap.
      const missing = lengths[1 - i]! - lengths[i]!;
      return (
        continuous(runs) ??
        continuous(runs, 0, true) ??
        (missing > 0 ? continuous(runs, missing) : undefined) ??
        reverseWalk(runs) ??
        runs
      );
    });
    const topA = crown(left),
      topB = crown(right);
    const [a, b] = topA && topB ? [topA, topB] : [left, pairedWalk(seam, left, right)];
    const first = b[0]!.from,
      last = b.at(-1)!.to;
    join(a[0]!.from, seam.direction === 'same' ? first : last);
    join(a.at(-1)!.to, seam.direction === 'same' ? last : first);
    // At a partial seam the corner of the original edge still tells
    // us which panel follows. It does not become a stitch or a weld.
    for (const { part, from, to } of [...a, ...b]) {
      const ends = partial.get(part);
      if (ends?.from) cutBack.set(from, endpoint(from.piece, ends.from));
      if (ends?.to) cutBack.set(to, endpoint(to.piece, ends.to));
    }
    const [sideA, ...tailA] = a.map((s) => s.part);
    const [sideB, ...tailB] = b.map((s) => s.part);
    return {
      ...seam,
      sideA,
      sideB,
      sideATail: tailA.length ? tailA : undefined,
      sideBTail: tailB.length ? tailB : undefined,
    };
  });
}
