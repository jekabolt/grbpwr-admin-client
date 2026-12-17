import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PieceFamily, PtMm, SizeRun } from '../types';
import { foundLine, offPath, printedPaths } from './stretch';

// 6f, 7 Dec — palto piece 5/72: a gap across a corner printed once, by size 80's tail, the common
// line and size 84's line (there: 1261 → 1264 → 1229). Size 76 is drawn [9, 3] on a 120 mm square;
// its strokes stop at (33, -60) and start again at (60, -36): the corner (60, -60) is between.
const sq = (h: number): PtMm[] => [
  { x: -h, y: -h },
  { x: h, y: -h },
  { x: h, y: h },
  { x: -h, y: h },
];
function dashes(path: PtMm[], skip: [number, number]): PtMm[][] {
  const out: PtMm[][] = [];
  let s = 0;
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i];
    const b = path[i + 1];
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    for (let t = 0; t + 9 <= L + 1e-9; t += 12) {
      const at = (u: number) => ({
        x: a.x + ((b.x - a.x) * u) / L,
        y: a.y + ((b.y - a.y) * u) / L,
      });
      if (s + t + 9 > skip[0] && s + t < skip[1]) continue;
      out.push([at(t), at(t + 9)]);
    }
    s += L;
  }
  return out;
}
const run = {
  sizes: [
    { rank: 0, label: '76', classId: 1 },
    { rank: 1, label: '80', classId: 2 },
    { rank: 2, label: '84', classId: 3 },
  ],
} as unknown as SizeRun;
const p = (x: number, y: number) => ({ x, y });
const A = { id: 101, pts: [p(20, -60), p(50, -60)] }; // size 80's tail
const B = { id: 102, pts: [p(50, -60), p(60, -60), p(60, -50)] }; // the common line round the corner
const C = { id: 103, pts: [p(60, -50), p(60, -20)] }; // size 84's line
function setOf(
  chains: { id: number; pts: PtMm[] }[],
  extra: { id: number; role: string; chains: number[] }[] = [],
) {
  return {
    classes: [
      { id: 1, role: 'size', chains: [], evidence: [{ kind: 'recovered-motif', motif: [9, 3] }] },
      { id: 2, role: 'size', chains: [101] },
      { id: 3, role: 'size', chains: [103] },
      { id: 5, role: 'common', chains: [102] },
      ...extra,
    ],
    chains,
  } as unknown as Pick<ChainSet, 'classes' | 'chains'>;
}
const family = {
  seed: 22,
  candidates: [
    {
      seed: 22,
      rank: 0,
      outcome: 'leak',
      outer: [],
      printedFragments: dashes([...sq(60), sq(60)[0]], [100, 140]),
    },
    { seed: 22, rank: 1, outcome: 'closed', outer: sq(55) },
  ],
} as unknown as PieceFamily;
const lineOf = (set: Pick<ChainSet, 'classes' | 'chains'>) =>
  foundLine(family, family.candidates[0] as PieceCandidate, set, run, [])!;
const cornerGap = (set: Pick<ChainSet, 'classes' | 'chains'>) =>
  lineOf(set).gaps.find((g) => Math.hypot(g.from.x - 33, g.from.y + 60) < 1)!;

describe('the stretch tool: a printed path of several chains across a gap (6f, 7 Dec)', () => {
  it('one path of three chains round a corner is proposed, named by whose print it is', () => {
    const g = cornerGap(setOf([A, B, C]));
    expect(g.printed).toBe(0);
    expect(g.proposal?.source).toBe('print');
    expect(g.proposal?.of).toEqual(['80', 'common', '84']);
    // on the print of other sizes: the operator's own click only (6f, 7 Dec)
    expect(g.proposal?.foreign).toEqual(['80', '84']);
    expect(g.proposal?.chain).toBeUndefined();
    const pts = g.proposal!.pts;
    expect(pts[0]).toEqual(g.from);
    expect(pts[pts.length - 1]).toEqual(g.to);
    // it goes round the corner, not across it
    expect(pts.some((q) => Math.hypot(q.x - 60, q.y + 60) < 1e-6)).toBe(true);
  });

  it('two different printed paths between the ends: nothing is proposed', () => {
    const D = { id: 104, pts: [p(50, -60), p(70, -60), p(70, -36), p(60, -36)] };
    const g = cornerGap(setOf([A, B, C, D], [{ id: 6, role: 'size', chains: [104] }]));
    expect(g.proposal).toBeUndefined();
  });

  it('of three paths only the one the ring takes counts: it is proposed', () => {
    // two ways round the other side, two chains each, weaving across the size's own strokes
    // (palto 5/72: 1236 → 1260 → 1262 and 1236 → 1234 → 1245): the ring does not take them
    const round = (o: number, id: number) => [
      {
        id,
        pts: [
          p(33, -60),
          p(33, -75 - o),
          p(-75 - o, -75 - o),
          p(-75 - o, 75 + o),
          p(75 + o, 75 + o),
        ],
      },
      {
        id: id + 1,
        pts: [p(75 + o, 75 + o), p(75 + o, 40), p(50, 30), p(75 + o, 20), p(50, 10), p(60, -36)],
      },
    ];
    const set = setOf(
      [A, B, C, ...round(0, 105), ...round(8, 107)],
      [{ id: 6, role: 'size', chains: [105, 106, 107, 108] }],
    );
    const g = cornerGap(set);
    // three printed paths are there; only one is taken
    expect(printedPaths(set.chains, g.from, g.to, 3.5, offPath(set, new Set()))).toHaveLength(3);
    expect(g.proposal?.of).toEqual(['80', 'common', '84']);
  });

  it("a chain that is nobody's print (no size, not common) is no part of a path", () => {
    const set = setOf([A, B, C]);
    const g = cornerGap({ ...set, classes: set.classes.filter((k) => k.id !== 5) });
    expect(g.proposal).toBeUndefined();
  });

  it('two chain ends a hair apart do not turn the path back at the joint', () => {
    // palto 5/72: 1261 ends 0.01 mm past where 1264 starts
    const A2 = { id: 101, pts: [p(20, -60), p(50.01, -60.005)] };
    const g = cornerGap(setOf([A2, B, C]));
    expect(g.proposal?.of).toEqual(['80', 'common', '84']);
    const pts = g.proposal!.pts;
    for (let i = 1; i < pts.length; i++)
      expect(pts[i].x >= pts[i - 1].x - 0.01 || pts[i].y >= pts[i - 1].y - 0.01).toBe(true);
  });

  it('a path on its own print and the common line is not foreign', () => {
    const set = setOf([A, B, C]);
    const own = {
      ...set,
      classes: set.classes.map((k) =>
        k.id === 1
          ? { ...k, chains: [101, 103] }
          : k.id === 2 || k.id === 3
            ? { ...k, chains: [] }
            : k,
      ),
    } as typeof set;
    const g = cornerGap(own);
    expect(g.proposal?.of).toEqual(['76', 'common', '76']);
    expect(g.proposal?.foreign).toBeUndefined();
  });

  it('one chain of another size straight across the gap is foreign too', () => {
    const across = { id: 101, pts: [p(20, -60), p(60, -60), p(60, -20)] };
    const g = cornerGap(setOf([across]));
    expect(g.proposal?.chain).toBe(101);
    expect(g.proposal?.foreign).toEqual(['80']);
  });

  it('an ignored chain is no part of a path', () => {
    const g = cornerGap(setOf([A, B, C], [{ id: 7, role: 'ignore', chains: [102] }]));
    expect(g.proposal).toBeUndefined();
  });

  it("a path whose joint is wider than the size's own blank is not one", () => {
    const far = { id: 103, pts: [p(60, -45), p(60, -20)] }; // 5 mm short of B's end, blank 3.5
    expect(cornerGap(setOf([A, B, far])).proposal).toBeUndefined();
  });
});
