import { expect, it } from 'vitest';
import { pathOf } from 'lib/grade-map/geom';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { patternImportDxfPhaseECadTablePieceKeyV1 as featureKey } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { markedTurnEnd, matchPocketMark, shortArc } from './sheet-band-joins';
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
