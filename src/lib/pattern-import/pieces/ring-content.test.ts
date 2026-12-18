import { describe, expect, it } from 'vitest';

import { classifyFeatures } from '../semantics/features';
import type { Chain, ChainSet, LineClass, PieceCandidate, PtMm } from '../types';
import { acceptOutlineEdit, applyOutlineAcceptances } from './accept-outline';
import type { GuardVerdict } from './guard';
import { cutOf, replacedFill } from './operator-cut';
import { ringContent } from './ring-content';

const pt = (x: number, y: number): PtMm => ({ x, y });
const rect = (x0: number, y0: number, x1: number, y1: number) => [
  pt(x0, y0),
  pt(x1, y0),
  pt(x1, y1),
  pt(x0, y1),
];
const len = (pts: PtMm[]) =>
  pts.slice(1).reduce((s, p, i) => s + Math.hypot(p.x - pts[i].x, p.y - pts[i].y), 0);

// Oahu BP 14-16: the internals are printed once for every size — 7 drill squares and 7 lines in
// the middle of the piece. The fill of this size stopped in a 4 × 4 mm corner ('tiny'); the
// operator's ring is the whole piece.
const lines: { pts: PtMm[]; closed: boolean }[] = [
  ...Array.from({ length: 7 }, (_, i) => ({
    pts: rect(40 + i * 20, 60, 43 + i * 20, 63),
    closed: true,
  })),
  ...Array.from({ length: 7 }, (_, i) => ({
    pts: [pt(40 + i * 20, 100), pt(40 + i * 20, 160)],
    closed: false,
  })),
];
const chains: Chain[] = lines.map(({ pts, closed }, id) => ({
  id,
  pts,
  closed,
  style: 0,
  motif: null,
  ranges: [{ path: id, from: 0, to: 1 }],
  lengthMm: len(pts),
}));
const internal: LineClass = {
  id: 0,
  role: 'internal',
  sizeLabel: null,
  chains: chains.map((c) => c.id),
  totalLengthMm: 0,
  evidence: [],
  confidence: 1,
};
const set: ChainSet = { chains, classes: [internal], bundles: [], orphans: [], warnings: [] };
const scene = { chains, texts: [] };
const piece = rect(0, 0, 200, 200);
const tiny: PieceCandidate = {
  seed: 1,
  rank: 4,
  outcome: 'tiny',
  outer: rect(2, 2, 6, 6),
  inside: [],
  walls: [],
  textsInside: [],
  bbox: { minX: 2, maxX: 6, minY: 2, maxY: 6 },
  areaMm2: 16,
  p95Mm: 0,
  sourceCoverage: 1,
};
const carried = (c: PieceCandidate) =>
  classifyFeatures(c, set).filter((f) => f.kind === 'drill' || f.kind === 'internal').length;

describe('a ring that replaced the fill holds what lies inside it', () => {
  it("an operator's ring over a 'tiny' fill: all 14 shared internals in inside and in the features", () => {
    const cut = cutOf({ ...tiny, operatorCorner: piece }, scene)!;
    expect(cut.inside).toEqual(chains.map((c) => c.id));
    expect(carried(cut)).toBe(14);
  });

  it('a size derived from its neighbours: the same', () => {
    const derived = { ...tiny, adjacentGrade: { points: piece, from: [3, 5] } } as PieceCandidate;
    const cut = cutOf(derived, scene)!;
    expect(cut.inside).toHaveLength(14);
    expect(carried(cut)).toBe(14);
  });

  it('no ring of the operator: the candidate as it was', () => {
    expect(cutOf(tiny, scene)).toBe(tiny);
  });

  // A held fill: closed, the guard warned. Accepted through "Accept current outline".
  const warned: GuardVerdict = {
    status: 'held',
    issues: [{ kind: 'corner_miss', at: pt(0, 0) } as never],
  };
  const accept = (c: PieceCandidate, kind: 'fill' | undefined) =>
    applyOutlineAcceptances(
      [{ seed: c.seed, candidates: [c] } as never],
      [acceptOutlineEdit(c, kind)!],
    )[0].candidates[0];

  it('the fill accepted as shown (the ring is the fill): its inside and walls are kept', () => {
    const fill = {
      ...tiny,
      outcome: 'closed',
      outer: piece,
      inside: [3],
      walls: [7],
      guard: warned,
    };
    const cut = accept(fill as PieceCandidate, 'fill');
    expect(cut.operatorCorner).toEqual(piece);
    expect(replacedFill(cut)).toBe(false);
    expect(cutOf(cut, scene)!.inside).toEqual([3]);
    expect(cutOf(cut, scene)!.walls).toEqual([7]);
  });

  it("an assembly accepted over a fill held on another size's line: the ring's own content, no fill walls", () => {
    // Oahu FP 26-28: the held fill ran along the 30-32 line (side x = 0); the assembly from the
    // printed marks lies on its own line (side x = 20). The 26-28 side edge lies inside the fill.
    const ownEdge = { ...chains[0], id: 30, pts: [pt(20.2, 5), pt(20.2, 195)], closed: false };
    const sceneE = { chains: [...chains, ownEdge], texts: [] };
    const own = rect(20, 0, 200, 200);
    const fill = {
      ...tiny,
      outcome: 'closed',
      outer: piece,
      inside: [...chains.map((c) => c.id), ownEdge.id],
      walls: [99],
      guard: warned,
      cornerBase: { points: own, guard: warned },
    } as PieceCandidate;
    const cut = accept(fill, undefined);
    expect(cut.operatorCorner).toEqual(own);
    expect(cut.outer).toEqual(own); // overwritten for drawing — not what decides
    expect(replacedFill(cut)).toBe(true);
    const written = cutOf(cut, sceneE)!;
    expect(written.inside).not.toContain(ownEdge.id);
    expect(written.inside).toEqual(chains.map((c) => c.id));
  });

  it('without the sheet (hasCut, silent inputs) the content is not read', () => {
    expect(cutOf({ ...tiny, operatorCorner: piece })!.inside).toEqual([]);
  });

  it('the same rule as a printed cut: a chain crossing the ring is not inside, nor a skipped wall', () => {
    const cross = { ...chains[0], id: 99, pts: [pt(190, 10), pt(230, 10)] };
    const r = ringContent(piece, [...chains, cross], [], new Set([0]));
    expect(r.inside).toEqual(chains.slice(1).map((c) => c.id));
  });

  // the edge of the piece: a notch across it, and an L tick with one leg on it (the fold-top mark)
  const edge = (id: number, pts: PtMm[]): Chain => ({
    id,
    pts,
    closed: false,
    style: 0,
    motif: null,
    ranges: [{ path: id, from: 0, to: 1 }],
    lengthMm: len(pts),
  });
  const notch = edge(20, [pt(100, -2), pt(100, 3)]);
  const tick = edge(21, [pt(0, 30), pt(0, 25.2), pt(4.7, 25.2)]);
  const edgeSet: ChainSet = {
    chains: [...chains, notch, tick],
    classes: [
      { ...internal, chains: [...internal.chains, tick.id] },
      { ...internal, id: 1, role: 'notch', chains: [notch.id] },
    ],
    bundles: [],
    orphans: [],
    warnings: [],
  };
  const edgeScene = { chains: edgeSet.chains, texts: [] };

  it("an operator's ring: a short mark across its edge is still the size's notch", () => {
    const cut = cutOf({ ...tiny, operatorCorner: piece }, edgeScene)!;
    const f = classifyFeatures(cut, edgeSet);
    expect(f.filter((x) => x.kind === 'notch')).toHaveLength(1);
  });

  it('an L tick with a leg on the ring (the fold line) is not inside and not a mark', () => {
    const cut = cutOf({ ...tiny, operatorCorner: piece }, edgeScene)!;
    expect(cut.inside).not.toContain(tick.id);
    expect(cut.inside).toHaveLength(14);
    const marks = classifyFeatures(cut, edgeSet).filter((x) => x.kind === 'internal');
    expect(marks.some((x) => x.ranges.some((r) => r.path === tick.id))).toBe(false);
  });
});
