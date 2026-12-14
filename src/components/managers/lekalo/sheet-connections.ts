import type { ShirtFixture } from './fixture';
import { pairShirtPatternSeam, useFittingNotches } from './fashioncraft-pattern-seams';
import { seamChains } from './seam-chain';

// Use the fitting assembly, after exclusions, split intervals and extra plies.
// A pose or a press can bring two pieces together without joining them.
export function sheetConnections(fixture: ShirtFixture) {
  const links = new Map(fixture.pieces.map((p) => [p.pieceId, new Set<string>()]));
  const join = (a: string, b: string) => {
    if (a === b || !links.has(a) || !links.has(b)) return;
    links.get(a)!.add(b);
    links.get(b)!.add(a);
  };
  function groups() {
    const seen = new Set<string>();
    const result: string[][] = [];
    for (const id of links.keys()) {
      if (seen.has(id)) continue;
      const unit = new Set([id]);
      for (const piece of unit) {
        seen.add(piece);
        for (const adjacent of links.get(piece)!) unit.add(adjacent);
      }
      result.push([...unit]);
    }
    return result.sort((a, b) => b.length - a.length);
  }

  const unchecked: number[] = [];
  for (const seam of fixture.seams) {
    const [a, b] = seamChains(seam);
    if (a.length === 1 || b.length === 1) {
      for (const left of a) for (const right of b) join(left.pieceId, right.pieceId);
      continue;
    }
    // A chain on each side can describe independent pairs. Only the actual
    // stitch partners join. Even coarse pairing keeps both ends of each span.
    const spacing = Math.max(
      ...[a, b].map((chain) => chain.reduce((sum, s) => sum + s.lengthMm, 0)),
    );
    try {
      const plan = pairShirtPatternSeam(
        fixture,
        seam,
        spacing,
        seam.stitchOn ?? 'sewing',
        useFittingNotches(fixture, seam),
      );
      if (plan.status === 'matched') {
        for (const pair of plan.pairs) join(pair.a.pieceId, pair.b.pieceId);
        continue;
      }
    } catch {
      // An edited path may no longer be readable. Do not certify its group.
    }
    unchecked.push(seam.operationNumber);
  }
  const edges = groups();
  for (const { a, b } of fixture.layerGuides ?? []) join(a.pieceId, b.pieceId);
  const stitched = fixture.layerGuides?.length ? groups() : edges;
  for (const { a, b, initiallyOpen } of fixture.authoredFasteners ?? []) {
    if (!initiallyOpen) join(a.pieceId, b.pieceId);
  }
  const closed = fixture.authoredFasteners?.length ? groups() : stitched;
  return { edges, stitched, closed, unchecked };
}

export function sheetPieceSteps(fixture: ShirtFixture, pieceId: string) {
  const sheets = fixture.sheetLayers;
  const key = sheets?.lineByPiece.get(pieceId);
  if (!key || !sheets?.card) return [];
  return sheets.card.operations
    .filter((step) => step.pieceLineKeys?.includes(key) || step.inputKeys?.includes(key))
    .map((step) => step.operationNumber)
    .sort((a, b) => a - b);
}
