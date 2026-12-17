import { expect, it } from 'vitest';
import { pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { patternImportDxfPhaseECadTablePieceKeyV1 as featureKey } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import {
  catchTurnEnd,
  facingReturn,
  markedTurnEnd,
  matchPocketMark,
  pointsToReturn,
  shortArc,
  takesReturn,
} from './sheet-band-joins';
import { stripStation } from './sheet-band-start';

it('takes the actual sloping edge, even across the end of the stitch contour', () => {
  const a = { x: 2, y: 3 },
    b = { x: 0, y: 0 };
  const border = [a, { x: 25, y: 3 }, { x: 25, y: 0 }, b];
  for (const ring of [border, [...border].reverse()]) {
    const edge = shortArc(ring, a, b);
    expect(edge?.points).toHaveLength(2);
    for (const [i, p] of [a, b].entries()) {
      expect(edge!.points[i]!.x).toBeCloseTo(p.x, 10);
      expect(edge!.points[i]!.y).toBeCloseTo(p.y, 10);
    }
    expect(edge?.length).toBeCloseTo(Math.hypot(2, 3));
    expect(shortArc(ring, b, a)?.backward).toBe(!edge?.backward);
    expect(shortArc(ring, a, a)).toBeUndefined();
    expect(shortArc(ring, { x: 4, y: 8 }, b)).toBeUndefined();
  }
});

it('preserves intermediate bends and rejects equal alternative paths', () => {
  const a = { x: 0, y: 0 },
    b = { x: 20, y: 0 },
    c = { x: 20, y: 10 },
    d = { x: 0, y: 10 };
  expect(shortArc([a, b, c, d], a, c)).toBeUndefined();
  const arc = shortArc([a, b, c, d], { x: 20, y: 6 }, { x: 17, y: 10 });
  expect(arc?.length).toBeCloseTo(7);
  expect(arc?.points).toEqual([{ x: 20, y: 6 }, c, { x: 17, y: 10 }]);
});

it('measures depth from the curved seam and keeps the rear corner beyond its end', () => {
  const edge = pathOf(
    [
      { x: 0, y: 0 },
      { x: 0.1, y: 0 },
      { x: 0.15, y: 0.005 },
      { x: 0.2, y: 0.015 },
    ],
    false,
  )!;
  const point = (x: number, y: number) => stripStation(edge, { x, y }, 0.02);
  expect(point(-0.005, 0.02)).toEqual({ u: -0.005, h: 0.02 });
  expect(point(0.2, 0.015).h).toBeCloseTo(0);
  expect(point(0.196, 0.035).h).toBeCloseTo(Math.hypot(0.004, 0.02), 6);
});

it('balances the two sections at a shared stitch without changing either full length', () => {
  const edge = (pieceId: string, lengthMm: number): ShirtSide => {
    const samples = [
      { x: 0, y: 0 },
      { x: lengthMm, y: 0 },
    ];
    return {
      pieceId,
      lengthMm,
      samples,
      fitSewingSamples: samples,
      vertexIds: ['p', 'q'],
      contourId: pieceId,
      range: [0, 1],
    };
  };
  const host = edge('shell', 141),
    wall = edge('wall', 141.02),
    back = edge('back', 141.02);
  const a: ShirtSeam = {
    id: 'a',
    name: 'a',
    operationNumber: 1,
    direction: 'same',
    proportional: true,
    stitchOn: 'sewing',
    sideA: host,
    sideB: wall,
  };
  const b: ShirtSeam = { ...a, id: 'b', operationNumber: 2, sideA: wall, sideB: back };
  const fixture = (xs: number[][]) =>
    ({
      pieces: [host, wall, back].map(({ pieceId }) => ({ pieceId, pieceLineKey: 'key' })),
      pieceFeatures: new Map(
        [host, wall, back].map(({ pieceId }, i) => [
          featureKey(pieceId, 'key'),
          { notches: xs[i]!.map((x) => ({ at: { x, y: 0 }, ranges: [] })) },
        ]),
      ),
      seams: [a, b],
    }) as unknown as ShirtFixture;
  const f = fixture([[53], [44], [44]]);
  const [first, second] = matchPocketMark(f, a, b)!;
  expect(first.sectionEase.map((t) => t.easeMm)).toEqual([-9, 9]);
  for (const seam of [first, second]) {
    const plan = pairShirtPatternSeam(f, seam, 14);
    if (plan.status !== 'matched') throw Error('unpaired');
    expect(plan.pairs.find((p) => p.notch)?.b.arcMm).toBeCloseTo(44);
  }
  expect(first.sideB.lengthMm - first.sideA.lengthMm).toBeCloseTo(0.02);
  expect(matchPocketMark(fixture([[53], [44], [41]]), a, b)).toBeUndefined();
  expect(matchPocketMark(fixture([[53], [44], []]), a, b)).toBeUndefined();
  expect(
    matchPocketMark(
      fixture([
        [53, 60],
        [44, 60],
        [44, 60],
      ]),
      a,
      b,
    ),
  ).toBeUndefined();
});

it('follows a marked return from the same corner on either winding', () => {
  const corner = { x: 12, y: 1 },
    prev = { x: 12, y: 16 };
  const border = [corner, { x: 3, y: 1 }, { x: -7, y: 1 }, { x: -7, y: 16 }, prev];
  const mark = { x: 3, y: -2 };
  const hem = [
    { x: 21, y: 9 },
    { x: 21, y: 6 },
    { x: 21, y: 0 },
    { x: 0, y: 0 },
  ];
  for (const ring of [border, [...border].reverse()]) {
    const found = markedTurnEnd(ring, corner, prev, [mark], hem);
    expect(found?.shell.length).toBeCloseTo(9);
    expect(found?.end).toEqual(hem[2]);
    for (const marks of [
      [],
      [mark, mark],
      [{ x: 12, y: 10 }],
      [{ x: -7, y: 1 }],
      [{ x: 4, y: -2 }],
    ]) {
      expect(markedTurnEnd(ring, corner, prev, marks, hem)).toBeUndefined();
    }
    expect(markedTurnEnd(ring, corner, prev, [mark], hem.slice(0, -1))).toBeUndefined();
  }
});

it('takes a directed cut notch or its registered sewing mark, never a mark pointing away', () => {
  const start = { x: 7, y: 1 },
    tip = { x: 7, y: 4 },
    end = { x: 7, y: 9 };
  const n: Parameters<typeof pointsToReturn>[0] = {
    at: start,
    seg: [start, tip],
    origin: 'detected',
  };
  expect(pointsToReturn(n, end)).toBe(true);
  expect(pointsToReturn({ ...n, seamSourceAt: end }, end)).toBe(true);
  expect(pointsToReturn(n, { x: 3, y: 9 })).toBe(false);
  expect(pointsToReturn(n, { x: 7, y: -3 })).toBe(false);
  expect(pointsToReturn({ ...n, seg: [start, start] }, end)).toBe(false);
  expect(pointsToReturn({ ...n, origin: 'operator' }, end)).toBe(false);
  expect(pointsToReturn({ ...n, markId: 'amended' }, end)).toBe(false);
});

it('preserves seams already occupying any portion of a straight return', () => {
  const at = (x: number, y = 0) => ({ x, y });
  const edge = [at(0), at(8), at(15)];
  expect(takesReturn(edge, [at(-8), at(0), at(0, 5)])).toBe(false);
  expect(takesReturn(edge, [at(5, -1), at(5, 6)])).toBe(false);
  expect(takesReturn(edge, [at(20), at(-4)])).toBe(true);
  expect(takesReturn(edge, [at(12), at(16)])).toBe(true);
  expect(takesReturn(edge, [at(4), at(2)])).toBe(true);
});

it('follows the free facing edge from the top corner and stops partway down it', () => {
  const corner = { x: 4, y: 1 },
    top = { x: 21, y: 1 },
    bottom = { x: 4, y: 86 };
  const border = [corner, { x: 4, y: 22 }, bottom, { x: 21, y: 86 }, top];
  for (const ring of [border, [...border].reverse()]) {
    const at = (start: typeof top, joined: typeof top) =>
      facingReturn(ring, start, joined, 32, [[corner, top]]);
    expect(at(corner, top)?.points.at(-1)).toEqual({ x: 4, y: 33 });
    expect(at(top, corner)?.points.at(-1)).toEqual({ x: 21, y: 33 });
    expect(at({ x: 6, y: 1 }, top)).toBeUndefined();
    expect(facingReturn(ring, corner, top, 32, [[bottom, { x: 4, y: 30 }]])).toBeUndefined();
    expect(facingReturn(ring, corner, top, 32, [[bottom, { x: 4, y: 33 }]])?.length).toBeCloseTo(
      32,
    );
    expect(facingReturn(ring, top, corner, 90, [])).toBeUndefined();
  }
  expect(
    facingReturn([corner, { x: 4.7, y: 18 }, bottom, top], corner, top, 32, []),
  ).toBeUndefined();
});

it('catches the facing between a marked shell and a turned band, leaving the other strip free', () => {
  const pt = (x: number, y: number) => ({ x, y });
  const a = pt(0, 0),
    b = pt(26, 0),
    notch = pt(0, 18);
  const piece = (id: string, depth: number) =>
    [id, [a, b, pt(26, depth), pt(0, depth), ...(id === 'outside' ? [notch] : [])]] as const;
  const pieces = [piece('outside', 89), piece('inside', 92), piece('band', 18), piece('loop', 92)];
  const fixture = (reverse: boolean) =>
    ({
      pieces: pieces.map(([pieceId]) => ({ pieceId, pieceLineKey: 'key' })),
      pieceFeatures: new Map(
        pieces.map(([id, path]) => [
          featureKey(id, 'key'),
          {
            seamAllowance: { sewing: reverse ? [...path].reverse() : path },
            notches:
              id === 'outside'
                ? [{ origin: 'detected', at: pt(-4, 18), seg: [pt(-4, 18), pt(-2, 18)] }]
                : [],
          },
        ]),
      ),
    }) as unknown as ShirtFixture;
  const side = (pieceId: string, points: (typeof a)[], backward = false): ShirtSide => {
    const samples = backward ? [...points].reverse() : points;
    return {
      pieceId,
      samples,
      fitSewingSamples: samples,
      vertexIds: ['p', 'q'],
      contourId: pieceId,
      lengthMm: pathOf(points, false)!.total,
      range: [0, 1],
      ...(backward ? { walkBackward: true } : {}),
    };
  };
  const pair = (sideA: ShirtSide, sideB: ShirtSide): ShirtSeam => ({
    id: 'test',
    name: 'test',
    direction: 'same',
    operationNumber: 1,
    sideA,
    sideB,
    stitchOn: 'sewing',
  });
  const band = side('band', [a, b]),
    facing = side('inside', [a, b], true);
  const outside = side('outside', [a, b]),
    loop = side('loop', [b, pt(26, 92)]);
  const waist = { ...pair(band, facing), sideBTail: [side('outside', [b, pt(26, 89)])] };
  const joined = pair(outside, facing);
  const end = pair(side('band', [pt(26, 18), notch, a]), side('other', [a, b]));
  const earlier = [waist, joined, pair(side('inside', [b, pt(26, 92)]), loop)];
  for (const reverse of [false, true]) {
    const make = (extra: ShirtSeam[] = [], through = true) =>
      catchTurnEnd(
        fixture(reverse),
        waist,
        joined,
        end,
        'band',
        side,
        [...earlier, ...extra],
        through,
      );
    const seam = make();
    const parts = [seam?.sideA, seam?.facing, seam?.sideB];
    expect(parts.map((p) => p?.pieceId)).toEqual(['outside', 'inside', 'band']);
    for (const part of parts) {
      expect(part?.lengthMm).toBeCloseTo(18);
      const points = [...part!.fitSewingSamples!];
      expect(part!.walkBackward ? points.reverse() : points).toEqual([a, notch]);
    }
    expect(make([], false)?.facing).toBeUndefined();
    expect(make([pair(side('inside', [pt(0, 9), pt(0, 58)]), loop)])).toBeUndefined();
    expect(make([pair(side('outside', [a, notch]), loop)])).toBeUndefined();
    expect(make([pair(side('inside', [notch, pt(0, 58)]), loop)])?.facing?.lengthMm).toBeCloseTo(
      18,
    );
  }
});

it('does not pull a bent shell edge straight just because its length matches the turned end', () => {
  const corner = { x: 0, y: 0 },
    top = { x: 19, y: 0 },
    mark = { x: 0, y: 22 };
  const band = [corner, mark, { x: 14, y: 22 }];
  const run = (x: number) => [corner, { x, y: 11 }, mark, { x: 0, y: 54 }, { x: 19, y: 54 }, top];
  for (const reverse of [false, true]) {
    const span = (x: number) =>
      markedTurnEnd(reverse ? run(x).reverse() : run(x), corner, top, [mark], band);
    expect(span(0)?.shell.length).toBeCloseTo(22);
    expect(span(1)).toBeUndefined();
    expect(span(-1)).toBeUndefined();
  }
});
