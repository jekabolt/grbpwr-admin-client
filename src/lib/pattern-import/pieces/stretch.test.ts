import { describe, expect, it } from 'vitest';
import type { ChainSet, PieceCandidate, PieceEdit, PieceFamily, PtMm, SizeRun } from '../types';
import {
  applyStretches,
  foundLine,
  handStretch,
  lineDefects,
  lineRing,
  ownBlankMm,
  strokeKey,
  strokeOutEdit,
} from './stretch';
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

describe('the stretch tool: the found line of a size, its gaps, and the operator closing them', () => {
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

  it('lineMm is the line the strokes cover, blanks inside a run included; foundMm their ink', () => {
    // 6f, 7 Dec: «43 mm of ~315 mm found» set ink against a perimeter
    const f = family(dashes(ring76, []));
    const line = foundLine(f, f.candidates[0] as PieceCandidate, set, run, [])!;
    // 480 mm square in [9, 3]: 40 dashes of 9 mm; the runs span the line but the blank at the seam
    expect(line.foundMm).toBe(360);
    expect(line.lineMm).toBeGreaterThanOrEqual(470);
    expect(line.lineMm).toBeLessThanOrEqual(480);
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

  it("a held size opens the stretch tool only on the operator's word; a ready one never (b9 7 Dec)", () => {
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

describe('the stretch tool on palto 22/72 (b9, 7 Dec): a closed line that is no ring', () => {
  const gaps: [number, number][] = [
    [40, 70],
    [215, 250],
  ];
  const closeAll = (line: ReturnType<typeof foundLine> & object, hand?: PtMm[]) =>
    line.gaps.map(
      (g): PieceEdit => ({
        kind: 'stretch',
        seed: 22,
        rank: 0,
        key: line.key,
        from: g.from,
        to: g.to,
        pts: g.bends ? handStretch(g.from, [{ x: 60, y: 60 }], g.to) : hand ?? [g.from, g.to],
        source: g.bends ? 'hand' : 'straight',
        by: 'operator',
      }),
    );

  it('a dash cross-stroke laid out and back into the line is dropped', () => {
    const along = -0.05;
    const frags = dashes(ring76, gaps);
    // split a dash on the left side (it runs down) at M, a 0.37 mm cross-stroke from M between
    const k = frags.findIndex((d) => d[0].x === -60 && d[0].y < 0 && d[0].y > -40);
    const [a, b] = frags[k];
    const m = { x: a.x, y: (a.y + b.y) / 2 };
    const tip = { x: m.x - 0.37, y: m.y + along };
    frags.splice(k, 1, [a, m], [m, tip], [m, b]);
    const f = family(frags);
    const line = foundLine(f, f.candidates[0] as PieceCandidate, set, run, [])!;
    expect(line.runs.flat().some((p) => p.x === tip.x && p.y === tip.y)).toBe(true);
    const accept: PieceEdit = { kind: 'found-line', seed: 22, rank: 0, key: line.key };
    const got = applyStretches([f], set, run, [accept, ...closeAll(line)])[0].candidates[0];
    expect(lineDefects(got.stretchLine!)).toEqual([]);
    expect(got.operatorCorner?.some((p) => p.x === tip.x && p.y === tip.y)).toBe(false);
  });

  it('every gap closed and no ring: the places are named, on their stretch; no outline', () => {
    const f = family(dashes(ring76, gaps));
    const line = foundLine(f, f.candidates[0] as PieceCandidate, set, run, [])!;
    const g = line.gaps.find((g) => !g.bends)!;
    // a stretch that runs past its middle and back over the same stored point
    const mid = { x: (g.from.x + g.to.x) / 2, y: g.from.y };
    const past = { x: mid.x + (g.to.x - g.from.x) / 4, y: g.from.y };
    const accept: PieceEdit = { kind: 'found-line', seed: 22, rank: 0, key: line.key };
    const got = applyStretches([f], set, run, [
      accept,
      ...closeAll(line, [g.from, past, mid, g.to]),
    ])[0].candidates[0];
    expect(got.operatorCorner).toBeUndefined();
    const d = lineDefects(got.stretchLine!);
    expect(d.length).toBeGreaterThan(0);
    expect(d.every((x) => x.part.gap === g.i)).toBe(true);
    expect(d.some((x) => x.kind === 'turns-back')).toBe(true);
  });

  it('a stroke laid out and back through two points is one place, not four crossings', () => {
    const f = family(dashes(ring76, gaps));
    const line = foundLine(f, f.candidates[0] as PieceCandidate, set, run, [])!;
    const g = line.gaps.find((g) => !g.bends)!;
    // palto 22/72 run 4: E, a cross-stroke 1.5 mm back, E again
    const e = { x: (g.from.x + g.to.x) / 2, y: g.from.y };
    const x1 = { x: e.x - 1.5, y: e.y + 0.6 };
    const x2 = { x: e.x - 1.2, y: e.y + 0.75 };
    const accept: PieceEdit = { kind: 'found-line', seed: 22, rank: 0, key: line.key };
    const got = applyStretches([f], set, run, [
      accept,
      ...closeAll(line, [g.from, e, x1, x2, e, g.to]),
    ])[0].candidates[0];
    expect(got.operatorCorner).toBeUndefined();
    const d = lineDefects(got.stretchLine!);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ kind: 'crosses', part: { gap: g.i } });
  });

  it('«remove this stroke»: a tick out of the line leaves a gap, its other words stay; undo', () => {
    const frags = dashes(ring76, gaps);
    // a tick across the left side (it runs down) at the end of a dash, slanted over the blank: the
    // run steps back onto it and crosses its own dash (palto 22/72, the ticks of the size-72 pen)
    const k = frags.findIndex((d) => d[0].x === -60 && d[0].y < 0 && d[0].y > -40);
    const [, b] = frags[k];
    const tick = [
      { x: -61, y: b.y + 2 },
      { x: -59, y: b.y - 1 },
    ];
    frags.splice(k + 1, 0, tick);
    const f = family(frags);
    const c = f.candidates[0] as PieceCandidate;
    const line = foundLine(f, c, set, run, [])!;
    const accept: PieceEdit = { kind: 'found-line', seed: 22, rank: 0, key: line.key };
    const closed = closeAll(line);
    const before = applyStretches([f], set, run, [accept, ...closed])[0].candidates[0];
    expect(lineDefects(before.stretchLine!).length).toBeGreaterThan(0);
    expect(before.operatorCorner).toBeUndefined();
    const out: PieceEdit = { kind: 'stroke-out', seed: 22, rank: 0, stroke: strokeKey(tick) };
    const after = foundLine(f, c, set, run, [accept, ...closed, out])!;
    // the line keeps its name and acceptance; the strokes out are named, not counted as found
    expect(after.key).toBe(line.key);
    expect(after.accepted).toBe(true);
    expect(after.out.map((s) => s.pts)).toEqual([tick]);
    expect(after.strokes.some((s) => s.key === strokeKey(tick))).toBe(false);
    expect(after.foundMm).toBeLessThanOrEqual(line.foundMm);
    // every stretch stays (each matched by its ends); the tick sat in a blank of the dash, so the
    // line joins across it again and no gap is left: the ring closes
    expect(after.gaps.every((g) => g.closed)).toBe(true);
    const mended = applyStretches([f], set, run, [accept, ...closed, out])[0].candidates[0];
    expect(lineDefects(mended.stretchLine!)).toEqual([]);
    expect(mended.operatorCorner).toBeDefined();
    expect(mended.operatorLine?.strokesOut).toBe(1);
    // undo puts it back
    const undone = foundLine(f, c, set, run, [accept, ...closed, out, { ...out, undo: true }])!;
    expect(undone.out).toEqual([]);
    expect(undone.runs).toEqual(line.runs);
  });

  it('«remove this stroke» on a stroke of the line itself: a gap is left, closed the usual way', () => {
    const frags = dashes(ring76, gaps);
    const dash = frags.find((d) => d[0].x === -60 && d[0].y < 0 && d[0].y > -40)!;
    const f = family(frags);
    const c = f.candidates[0] as PieceCandidate;
    const line = foundLine(f, c, set, run, [])!;
    const accept: PieceEdit = { kind: 'found-line', seed: 22, rank: 0, key: line.key };
    const closed = closeAll(line);
    const out: PieceEdit = { kind: 'stroke-out', seed: 22, rank: 0, stroke: strokeKey(dash) };
    const after = foundLine(f, c, set, run, [accept, ...closed, out])!;
    const open = after.gaps.filter((g) => !g.closed);
    expect(open).toHaveLength(1);
    expect(open[0].mm).toBeCloseTo(15, 6);
    expect(
      applyStretches([f], set, run, [accept, ...closed, out])[0].candidates[0].operatorCorner,
    ).toBeUndefined();
    const got = applyStretches([f], set, run, [
      accept,
      ...closed,
      out,
      closeAll(after)[open[0].i],
    ])[0].candidates[0];
    expect(got.operatorCorner).toBeDefined();
    expect(got.operatorLine?.strokesOut).toBe(1);
  });

  it('the program does not propose a printed line the ring cannot take; a clean one it does', () => {
    const line = (pts: PtMm[]) => {
      const s = { ...set, chains: [{ id: 7, pts }] } as unknown as typeof set;
      const f = family(dashes(ring76, gaps));
      return foundLine(f, f.candidates[0] as PieceCandidate, s, run, [])!;
    };
    const y = -60;
    const clean = line([
      { x: -30, y },
      { x: -5, y },
      { x: 20, y },
    ]).gaps.find((g) => !g.bends)!;
    expect(clean.proposal?.source).toBe('print');
    const back = line([
      { x: -30, y },
      { x: -5, y },
      { x: -10, y },
      { x: -2, y },
      { x: 20, y },
    ]).gaps.find((g) => !g.bends)!;
    expect(back.proposal).toBeUndefined();
    expect(back.refused).toBe('print');
  });
});

it('keeps a recoverable transverse stroke out of the proposed exterior between two ready sizes', () => {
  const shape = (radius: number) => [
    { x: -radius, y: -radius },
    { x: radius, y: -radius },
    { x: radius, y: radius },
    { x: -radius, y: radius },
  ];
  const segment = (x: number, y: number, dx: number, dy: number) => [
    { x, y },
    { x: x + dx, y: y + dy },
  ];
  const interior = segment(50, 0, -12, 0),
    edge = segment(50, 1, 0, 9),
    corner = segment(49, 45, -4, 0);
  const fragments = [edge, corner, interior];
  const make = (from: number, sz: number): PieceCandidate =>
    ({
      seed: 22,
      rank: from,
      outcome: 'closed',
      outer: shape(sz),
      guard: { status: 'ready', issues: [] },
    }) as unknown as PieceCandidate;
  const base = family(fragments).candidates[0];
  const open: PieceCandidate = {
    ...base,
    rank: 1,
    gradeHint: { pred: shape(50), from: [0, 2], refusals: [] },
    printedFragmentSources: fragments.map((line, op) => ({
      line,
      src: { file: 'a', page: 0, op, sub: 0 },
      from: 0,
      to: 1,
    })),
  };
  const f = { ...family(fragments), candidates: [make(0, 49), open, make(2, 51)] };
  const prior = foundLine(f, { ...open, gradeHint: undefined }, set, run, [])!;
  const line = foundLine(f, open, set, run, [])!;
  expect(line.out.map((o) => o.pts)).toEqual([interior]);
  expect(line.strokes.map((s) => s.pts)).toContainEqual(corner);
  expect(line.strokes.map((s) => s.pts)).toContainEqual(edge);
  expect(line.accepted).toBe(false);
  expect(open.printedFragments).toEqual(fragments);
  const restored = foundLine(f, open, set, run, [strokeOutEdit(line, line.out[0].key, true)])!;
  expect(restored.out).toEqual([]);
  const old = foundLine(f, open, set, run, [
    { kind: 'found-line', seed: 22, rank: 1, key: prior.key },
  ])!;
  expect(old.accepted).toBe(true);
  expect(old.runs).toEqual(prior.runs);
});
