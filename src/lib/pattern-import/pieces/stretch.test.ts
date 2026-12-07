import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PieceEdit, PieceFamily, PtMm, SizeRun } from '../types';
import { applyStretches, foundLine, handStretch, lineRing, ownBlankMm } from './stretch';
import type { GuardVerdict } from './guard';

// size 76 is drawn [9, 3]: 9 mm strokes, 3 mm blanks, 5 mm outside the closed square of size 80
const sq = (h: number): PtMm[] => [
  { x: -h, y: -h },
  { x: h, y: -h },
  { x: h, y: h },
  { x: -h, y: h },
];
/** Dashes along a polyline, skipping [skipFrom, skipTo) of its arc length. */
function dashes(path: PtMm[], skip: [number, number][]): PtMm[][] {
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
      if (skip.some(([lo, hi]) => s + t + 9 > lo && s + t < hi)) continue;
      out.push([at(t), at(t + 9)]);
    }
    s += L;
  }
  return out;
}
const ring76 = [...sq(60), sq(60)[0]];
const run = {
  sizes: [
    { rank: 0, label: '76', classId: 1 },
    { rank: 1, label: '80', classId: 2 },
  ],
} as unknown as SizeRun;
const set = {
  classes: [{ id: 1, evidence: [{ kind: 'recovered-motif', motif: [9, 3] }] }],
  chains: [],
} as unknown as Pick<ChainSet, 'classes' | 'chains'>;

function family(frags: PtMm[][]): PieceFamily {
  return {
    seed: 22,
    candidates: [
      { seed: 22, rank: 0, outcome: 'leak', outer: [], printedFragments: frags },
      { seed: 22, rank: 1, outcome: 'closed', outer: sq(55) },
    ],
  } as unknown as PieceFamily;
}

describe('«участок»: the found line of a size, its gaps, and the operator closing them', () => {
  it('reads the own blank from the class motif, with the dash-train tolerance', () => {
    expect(ownBlankMm(set, run, 0)).toBeCloseTo(3 + 0.4 + 0.03 * 3, 6);
    expect(ownBlankMm(set, run, 1)).toBe(0.3); // no rhythm read: the snap
  });

  it('joins the dash blanks itself and leaves the real gaps, a corner one without a proposal', () => {
    // one gap mid-side (straight), one across the corner at (60, 60) (bends)
    const f = family(
      dashes(ring76, [
        [40, 70],
        [215, 250],
      ]),
    );
    const line = foundLine(f, f.candidates[0] as PieceCandidate, set, run, [])!;
    expect(line.template.rank).toBe(1);
    expect(line.runs.length).toBe(2);
    expect(line.gaps.length).toBe(2);
    const bends = line.gaps.map((g) => g.bends).sort();
    expect(bends).toEqual([false, true]);
    const straight = line.gaps.find((g) => !g.bends)!;
    expect(straight.proposal?.source).toBe('straight');
    expect(line.gaps.find((g) => g.bends)!.proposal).toBeUndefined();
    expect(line.joins.length).toBeGreaterThan(20);
    expect(line.accepted).toBe(false);
  });

  it('nothing goes into the ring silently; accepted with every gap closed, it is the cut', () => {
    const f = family(
      dashes(ring76, [
        [40, 70],
        [215, 250],
      ]),
    );
    const c = f.candidates[0] as PieceCandidate;
    const line = foundLine(f, c, set, run, [])!;
    const accept: PieceEdit = { kind: 'found-line', seed: 22, rank: 0, key: line.key };
    const close = line.gaps.map(
      (g): PieceEdit => ({
        kind: 'stretch',
        seed: 22,
        rank: 0,
        key: line.key,
        from: g.from,
        to: g.to,
        pts: g.bends ? handStretch(g.from, [{ x: 60, y: 60 }], g.to) : [g.from, g.to],
        source: g.bends ? 'hand' : 'straight',
        by: g.bends ? 'operator' : 'program',
      }),
    );
    // only the line accepted: no ring yet
    const half = applyStretches([f], set, run, [accept, close[0]]);
    expect(half[0].candidates[0].operatorCorner).toBeUndefined();
    expect(half[0].candidates[0].stretchLine?.gaps.filter((g) => g.closed).length).toBe(1);
    const done = applyStretches([f], set, run, [accept, ...close]);
    const got = done[0].candidates[0];
    expect(got.operatorCorner?.length).toBeGreaterThan(3);
    expect(got.ringOrigin).toBe('ring');
    expect(got.operatorLine?.stretches.map((s) => s.source).sort()).toEqual(['hand', 'straight']);
    expect(got.operatorPatches?.length).toBe(2);
    expect(lineRing(got.stretchLine!)).toBeDefined();
    // undo of one stretch: the gap is open again, no ring
    const undo: PieceEdit = {
      ...(close[1] as Extract<PieceEdit, { kind: 'stretch' }>),
      undo: true,
    };
    expect(
      applyStretches([f], set, run, [accept, ...close, undo])[0].candidates[0].operatorCorner,
    ).toBeUndefined();
  });

  it('«use the outline of size M» takes the closed ring as it is; null undoes it', () => {
    const f = family(dashes(ring76, []));
    const take: PieceEdit = { kind: 'outline-of', seed: 22, rank: 0, from: 1 };
    const got = applyStretches([f], set, run, [take])[0].candidates[0];
    expect(got.operatorCorner).toEqual(sq(55));
    expect(got.operatorLine?.outlineOf).toBe(1);
    const back = applyStretches([f], set, run, [take, { ...take, from: null }])[0].candidates[0];
    expect(back.operatorCorner).toBeUndefined();
  });

  it("a held size opens «участок» only on the operator's word; a ready one never (b9 7 Dec)", () => {
    const frags = dashes(ring76, [[40, 70]]);
    const held = (status: 'held' | 'ready'): PieceFamily =>
      ({
        seed: 22,
        candidates: [
          {
            seed: 22,
            rank: 0,
            outcome: 'closed',
            // the fill closed it on the wrong line (size 80's)
            outer: sq(55),
            guard: { status, issues: [] } as unknown as GuardVerdict,
            printedFragments: frags,
          },
          { seed: 22, rank: 1, outcome: 'closed', outer: sq(55) },
        ],
      }) as unknown as PieceFamily;
    const open: PieceEdit = { kind: 'stretch-open', seed: 22, rank: 0 };
    // not opened: the held size stays as the fill closed it
    expect(
      applyStretches([held('held')], set, run, [])[0].candidates[0].stretchLine,
    ).toBeUndefined();
    // a ready size: the word changes nothing
    expect(
      applyStretches([held('ready')], set, run, [open])[0].candidates[0].stretchLine,
    ).toBeUndefined();
    const f = held('held');
    const line = foundLine(f, f.candidates[0] as PieceCandidate, set, run, [open])!;
    expect(line.gaps.length).toBe(1);
    const accept: PieceEdit = { kind: 'found-line', seed: 22, rank: 0, key: line.key };
    const g = line.gaps[0];
    const close: PieceEdit = {
      kind: 'stretch',
      seed: 22,
      rank: 0,
      key: line.key,
      from: g.from,
      to: g.to,
      pts: [g.from, g.to],
      source: 'straight',
      by: 'program',
    };
    const got = applyStretches([f], set, run, [open, accept, close])[0].candidates[0];
    expect(got.operatorCorner?.length).toBeGreaterThan(3);
    expect(got.ringOrigin).toBe('ring');
    expect(got.outer).toEqual(sq(55)); // the fill's ring is kept under it
    // undo of the opening: back to the fill's ring
    const back = applyStretches([f], set, run, [open, accept, close, { ...open, undo: true }])[0]
      .candidates[0];
    expect(back.operatorCorner).toBeUndefined();
    expect(back.stretchLine).toBeUndefined();
  });
});
