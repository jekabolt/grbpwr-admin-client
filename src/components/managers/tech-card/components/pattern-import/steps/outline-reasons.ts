import type { PieceCandidate, PtMm } from 'lib/pattern-import/types';
import { segNearest } from 'lib/pattern-import/pieces/geom';
import { faultWords, type Fault } from 'lib/pattern-import/pieces/guard/geometry';

/** A refusal in a row's few words; the whole of REFUSED is the row's title. */
export const REFUSED_SHORT: Record<NonNullable<PieceCandidate['gradeRefusal']>, string> = {
  'sizes-not-distinguished': 'sizes drawn alike',
  'size-count': 'size count open',
  'grade-ambiguous': 'two size layouts fit',
};

export const guardLabels = faultWords;

type ReviewLocation = { issue: number; indices: number[]; label: string };

// The turn detector samples at up to 0.5 mm, with a 16-sample window for a spur.
// Pair a corner diagnosis with a spur at that corner, including across the ring seam.
export function outlineLocations(issues: Fault[], ring: readonly PtMm[]): ReviewLocation[] {
  const corner = (f: Fault) => ['corner_over', 'corner_miss', 'corner_blind'].includes(f.kind);
  const stations = new Map<number, number>();
  let perimeter = 0;
  function station(index: number) {
    const cached = stations.get(index);
    if (cached !== undefined) return cached;
    let best = Infinity;
    let position = 0;
    let length = 0;
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      const segment = Math.hypot(a.x - b.x, a.y - b.y);
      const near = segNearest(issues[index].at, a, b);
      if (near.d < best) {
        best = near.d;
        position = length + near.u * segment;
      }
      length += segment;
    }
    perimeter = length;
    stations.set(index, position);
    return position;
  }
  function sameCorner(a: number, b: number) {
    const p = issues[a].at;
    const q = issues[b].at;
    if (Math.hypot(p.x - q.x, p.y - q.y) > 1 || ring.length < 3) return false;
    const distance = Math.abs(station(a) - station(b));
    return Math.min(distance, perimeter - distance) <= 8;
  }
  const pairs = new Map<number, number>();
  for (const [i, issue] of issues.entries()) {
    if (issue.kind !== 'spur') continue;
    const corners = issues.flatMap((f, j) => (corner(f) && sameCorner(i, j) ? [j] : []));
    if (corners.length === 1) pairs.set(i, corners[0]);
  }
  return issues.flatMap((f, i) => {
    if (pairs.has(i)) return [];
    const indices = [i, ...[...pairs].filter(([, j]) => j === i).map(([spur]) => spur)];
    return [
      { issue: i, indices, label: indices.length > 1 ? 'Correct corner' : guardLabels[f.kind] },
    ];
  });
}

/** Explain the first documented reason that this size has no closed cut. */
/** `onPieces`: said on the pieces step itself — no «close it on the pieces step» (b9, 7 Dec A5). */
export function leakReason(c: PieceCandidate, onPieces = false): string {
  // b9/b3 (Leah 7 Dec): a size opened by a join says so, not the general «could not confirm»
  if (c.mergeOpen)
    return c.mergeOpen.why === 'no-outline'
      ? 'This piece was joined with an outline that has no line in this size.'
      : c.mergeOpen.why === 'repair'
        ? 'This piece was joined with an outline closed in this size only by its own grade.'
        : 'This piece was joined with an outline that has no closed line in this size.';
  const why = c.gradeHint?.refusals[0] ?? c.gradeTryWhy?.[0];
  if (why === 'not-bracketed')
    return onPieces
      ? 'No smaller and larger outline of this piece is confirmed to derive this size from.'
      : 'No smaller and larger outline of this piece is confirmed to derive this size from: close it on the pieces step, or say it is not here.';
  if (why?.startsWith('E1'))
    return 'Too little of the outline could be traced to lines for this size.';
  if (why?.startsWith('E2'))
    return 'The lines for this size leave an unsupported stretch at the gap.';
  return 'The lines on the sheet could not confirm a closed cut for this size.';
}

export function outlineReason(c: PieceCandidate): string {
  if (c.operatorCorner) return 'Operator confirmed';
  if (c.hole) return 'Cut meets a missing page';
  switch (c.outcome) {
    case 'refused':
      return c.gradeRefusal ? REFUSED_SHORT[c.gradeRefusal] : 'Size outline unresolved';
    case 'leak':
      return 'Fill escapes the piece';
    case 'merged':
      return 'Fill contains multiple pieces';
    case 'tiny':
      return 'Filled area is too small';
    case 'closed':
      return c.guard?.status === 'not-judged'
        ? 'Size stroke unverified'
        : 'Outer contour needs review';
  }
}

/** A size's own remarks, worst first: a measured one by its millimetres, then the unmeasured. */
export function worstFirst(remarks: readonly Fault[]): Fault[] {
  return [...remarks].sort((a, b) => (b.mm ?? -1) - (a.mm ?? -1));
}

const REMARK_PHRASE: Record<Fault['kind'], [string, string]> = {
  corner_miss: ['corner missed', 'corners missed'],
  corner_over: ['corner overshot', 'corners overshot'],
  corner_blind: ['corner not seen in this size', 'corners not seen in this size'],
  spur: ['sharp turn', 'sharp turns'],
  jog: ['sideways step', 'sideways steps'],
  jump: ['stretch on another size', 'stretches on another size'],
  own: ['stretch whose line is not this size’s', 'stretches whose line is not this size’s'],
};
const NUMBER = ['', 'a', 'two', 'three', 'four', 'five', 'six'];

/**
 * The outline check's remarks on one size in plain words, one line per kind, worst kind first:
 * «four corners missed by 0.6–1.1 mm», «a sideways step of 1.9 mm» (b9, 6 Dec: (c)).
 */
export function remarkLines(remarks: readonly Fault[]): string[] {
  const byKind = new Map<Fault['kind'], Fault[]>();
  for (const f of worstFirst(remarks)) byKind.set(f.kind, [...(byKind.get(f.kind) ?? []), f]);
  return [...byKind].map(([kind, fs]) => {
    const n = fs.length;
    const [one, many] = REMARK_PHRASE[kind];
    const count = n === 1 ? (kind === 'jog' || kind === 'spur' ? 'a' : 'one') : NUMBER[n] ?? `${n}`;
    const mm = fs.flatMap((f) => (f.mm != null ? [f.mm] : []));
    const lo = Math.min(...mm);
    const hi = Math.max(...mm);
    const by = !mm.length
      ? ''
      : lo.toFixed(1) === hi.toFixed(1)
        ? ` ${kind === 'jog' || kind === 'spur' ? 'of' : 'by'} ${hi.toFixed(1)} mm`
        : ` by ${lo.toFixed(1)}–${hi.toFixed(1)} mm`;
    return `${count} ${n === 1 ? one : many}${by}`;
  });
}

/** A queue row's few words when its own place is not what the size's check says (b9 (c)). */
export function worstWords(remarks: readonly Fault[]): string | null {
  const [w] = worstFirst(remarks);
  if (!w) return null;
  const more = remarks.length > 1 ? ` · ${remarks.length} remarks` : '';
  return `${faultWords[w.kind]}${w.mm != null ? ` ${w.mm.toFixed(1)} mm` : ''}${more}`;
}
