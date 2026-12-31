import type { SeamLengthDiagnostic as Row } from './seam-length-check';
import type { ShirtSeam } from './fixture';
import { seamWalkContact, type SeamWalkPlan } from './seam-walk';
import { seamChains } from './seam-chain';

// Indices address the stored spans. The UI and notch distances walk in sewing
// order, which can run backwards on both the chain and the individual span.
export type SpanAddress = { side: 0 | 1; index: number };
export type SpanSelection = readonly [number, number];
export function compound(seam: ShirtSeam) {
  return !!(seam.sideATail?.length || seam.sideBTail?.length);
}
export function orderedSpans(row: Row, side: 0 | 1) {
  const backward = side === 1 && row.seam.direction === 'reversed';
  const stored = row.sides[side].map((span, index) => ({ span, index }));
  let start = 0;
  return (backward ? stored.reverse() : stored).map(({ span, index }, ordinal) => {
    const reverse = backward !== !!span.walkBackward;
    const lo = start;
    start += span.lengthMm;
    return { span, index, side, ordinal, reverse, lo, hi: start };
  });
}
// A section may span pieces on either side. Match the midpoint of each
// overlap in sewing order, staying between the same two notch stations.
export function chainContacts(plan: SeamWalkPlan) {
  return plan.sections.flatMap((section) => {
    const stops = [0, 1];
    for (const runs of [section.a, section.b]) {
      if (!runs.length) return [];
      const start = runs[0]!.stations[0]!.arcMm;
      const length = runs.at(-1)!.stations.at(-1)!.arcMm - start;
      if (length <= 0) return [];
      for (const run of runs.slice(0, -1)) {
        stops.push((run.stations.at(-1)!.arcMm - start) / length);
      }
    }
    stops.sort((a, b) => a - b);
    return stops.slice(1).flatMap((end, i) => {
      const start = stops[i]!;
      if (end - start < 1e-6) return [];
      const t = (start + end) / 2;
      const a = seamWalkContact(section.a, t),
        b = seamWalkContact(section.b, t);
      return a && b ? [{ a, b }] : [];
    });
  });
}
export function lengthsByPiece(row: Row, format: (mm: number) => string) {
  const sums = new Map<string, number>();
  for (const span of row.sides.flat()) {
    sums.set(span.pieceId, (sums.get(span.pieceId) ?? 0) + span.lengthMm);
  }
  return new Map([...sums].map(([key, total]) => [key, format(total)]));
}
export function chooseSpans(seam: ShirtSeam, active: string): SpanSelection {
  const [a, b] = seamChains(seam);
  const first = a.findIndex((v) => v.pieceId === active);
  const second = b.findIndex((v) => v.pieceId === active);
  return [
    first < 0 ? 0 : first,
    second < 0 ? (seam.direction === 'reversed' ? b.length - 1 : 0) : second,
  ];
}
export function verifySpans(
  before: Row,
  after: Row,
  selected: SpanSelection,
  choice: 'first' | 'second' | 'both',
) {
  if (
    after.passes ||
    before.seam.direction !== after.seam.direction ||
    before.ratio !== after.ratio ||
    JSON.stringify(before.seam.sectionEase) !== JSON.stringify(after.seam.sectionEase)
  )
    throw Error('The sewing order or planned ease changed. Review the join.');
  for (const side of [0, 1] as const) {
    const spans = before.sides[side],
      next = after.sides[side];
    if (spans.length !== next.length || !spans[selected[side]])
      throw Error('Choose a section on each side.');
    for (const [index, span] of spans.entries()) {
      const updated = next[index]!;
      if (
        span.pieceId !== updated.pieceId ||
        span.walkBackward !== updated.walkBackward ||
        span.vertexIds[0] !== updated.vertexIds[0] ||
        span.vertexIds.at(-1) !== updated.vertexIds.at(-1)
      )
        throw Error('A section lost its endpoints. Review the whole seam.');
      if (
        index === selected[side] &&
        (choice === 'both' || choice === (side === 0 ? 'first' : 'second'))
      )
        continue;
      if (Math.abs(span.lengthMm - updated.lengthMm) > 0.05)
        throw Error('Another section would change length. Adjust the join by hand.');
    }
  }
}
