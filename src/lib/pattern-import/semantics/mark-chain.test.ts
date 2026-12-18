// b9, 7 Dec: a hole and an inner line carry the chain they were read from — the Meaning step's box
// takes chains, and counts exactly the marks of those chains.
import { expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PtMm } from '../types';
import { classifyFeatures } from './features';

const pt = (x: number, y: number): PtMm => ({ x, y });
const square = (x: number, y: number, s: number) => [
  pt(x, y),
  pt(x + s, y),
  pt(x + s, y + s),
  pt(x, y + s),
];

it('a hole and an inner line name their source chain', () => {
  const lines: { pts: PtMm[]; closed: boolean }[] = [
    { pts: square(30, 30, 3), closed: true }, // a small closed loop: a hole
    { pts: [pt(10, 60), pt(50, 60)], closed: false }, // a line inside: an inner line
  ];
  const chains = lines.map((l, k) => ({
    id: k,
    pts: l.pts,
    closed: l.closed,
    style: 0,
    motif: null,
    ranges: [{ path: k, from: 0, to: 1 }],
    lengthMm: 40,
  }));
  const set = { chains, classes: [], bundles: [], orphans: [], warnings: [] } as ChainSet;
  const cand: PieceCandidate = {
    seed: 0,
    rank: 0,
    outcome: 'closed',
    outer: [pt(0, 0), pt(80, 0), pt(80, 80), pt(0, 80)],
    inside: [0, 1],
    walls: [],
    textsInside: [],
    bbox: { minX: 0, maxX: 80, minY: 0, maxY: 80 },
    areaMm2: 6400,
    p95Mm: 0,
    sourceCoverage: 1,
  };
  const f = classifyFeatures(cand, set);
  const hole = f.find((x) => x.kind === 'drill');
  const line = f.find((x) => x.kind === 'internal');
  expect(hole && 'chain' in hole ? hole.chain : null).toBe(0);
  expect(line && 'chain' in line ? line.chain : null).toBe(1);
});
