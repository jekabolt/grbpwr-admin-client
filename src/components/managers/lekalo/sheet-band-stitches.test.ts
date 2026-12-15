import { expect, it } from 'vitest';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { pairSewingPaths } from './pair-sewing-paths';
import {
  sharedFacingGrid,
  alignedTurn,
  coverAcrossFacing,
  crossingAt,
  followTopstitch,
  startsOnSeam,
} from './sheet-band-stitches';

const pt = (x: number, y: number) => ({ x, y });
const strip = pt(5, 6),
  host = pt(4, 9);
const hem = [pt(-41, 38), pt(68, 38)];
const stitches = [pt(5, 38)];
const station = { strip, host, pieceId: 'side' };
const seam = {
  stitchOn: 'sewing',
  sideA: { pieceId: 'side', fitSewingSamples: [host, pt(4, 45)] },
  sideB: { pieceId: 'second', fitSewingSamples: [pt(16, 11), pt(16, 47)] },
} as unknown as ShirtSeam;

it('stitches to the far edge of the turn, staying on one lip of the opening', () => {
  const match = crossingAt([station], seam, hem, stitches)!;
  expect(match.a[0]).toEqual(strip);
  expect(match.a[1]!.x).toBeCloseTo(5);
  expect(match.a[1]!.y).toBeCloseTo(38);
  expect(match.b).toEqual([host, pt(4, 41)]);
  expect(match.stations).toBe(4);
  expect(match.pieceId).toBe('side');
  const other = { strip, host: pt(16, 11), pieceId: 'second' };
  expect(crossingAt([station, other], seam, hem, stitches)).toEqual(match);
  expect(
    crossingAt([station, { ...other, strip: pt(27, 6) }], seam, hem, stitches),
  ).toBeUndefined();
});

it('follows a reversed stitching path from the registered end and keeps the intermediate points', () => {
  const sideA = { ...seam.sideA, fitSewingSamples: [pt(4, 64), pt(4, 31), host] };
  const path = crossingAt([station], { ...seam, sideA }, [...hem].reverse(), stitches)!;
  expect(path.b).toEqual([host, pt(4, 31), pt(4, 41)]);
  expect(path.a[1]!.y).toBeCloseTo(38);
});

it('does not continue through an unrelated edge, an end cap or a zipper', () => {
  expect(crossingAt([{ ...station, host: pt(4, 24) }], seam, hem, stitches)).toBeUndefined();
  expect(crossingAt([station], seam, [pt(11, 38), pt(45, 38)], stitches)).toBeUndefined();
  expect(crossingAt([station], seam, [pt(-30, 55), pt(90, 55)], stitches)).toBeUndefined();
  expect(crossingAt([station], { ...seam, stitchOn: 'cut' }, hem, stitches)).toBeUndefined();
  expect(
    crossingAt([station], { ...seam, zipper: {} } as ShirtSeam, hem, stitches),
  ).toBeUndefined();
});

it('shares an existing stitch at both ends and does not invent an anchor beyond the last one', () => {
  const offset = pt(7, 38);
  const match = crossingAt([station], seam, hem, [pt(-10, 38), offset, pt(20, 38)])!;
  expect(match.a[1]).toBe(offset);
  expect(match.b.at(-1)!.y - host.y).toBeCloseTo(Math.hypot(2, 32));
  expect(crossingAt([station], seam, hem, [pt(16, 38)])).toBeUndefined();
  expect(crossingAt([station], seam, hem, [pt(5, 6)])).toBeUndefined();
});

it('reuses the first stitch only on the matching seam, even when it walks the other way', () => {
  const input = {
    vertices: [host, strip, strip].map(({ x, y }) => ({ flat: [x / 1000, y / 1000] })),
    panels: ['host', 'inside', 'outside'].map((id, i) => ({ id, vertexStart: i, vertexCount: 1 })),
    seams: [{ id: 'join', pairs: [[0, 1]] }],
  } as unknown as Parameters<typeof startsOnSeam>[0];
  expect(startsOnSeam(input, 'join', strip, host, 'inside', 'host')).toBe(true);
  expect(startsOnSeam(input, 'join', host, strip, 'host', 'inside')).toBe(true);
  expect(startsOnSeam(input, 'join', strip, host, 'outside', 'host')).toBe(false);
  expect(startsOnSeam(input, 'join', pt(8, 8), host, 'inside', 'host')).toBe(false);
  expect(startsOnSeam(input, 'another', strip, host, 'inside', 'host')).toBe(false);
});

it('walks only the free portion to a facing and keeps the corner on either chain direction', () => {
  const shape = [pt(0, 0), pt(100, 0), pt(100, 80), pt(0, 80)];
  const pieces = ['shell', 'facing'].map((pieceId) => ({
    pieceId,
    pieceLineKey: pieceId,
    cameraMm: { minX: 0, maxX: 100, minY: 0, maxY: 80 },
    contours: [
      { role: 'sewing-boundary', closed: true, vertices: shape.map((pointMm) => ({ pointMm })) },
    ],
  }));
  const f = {
    pieces,
    tableProjection: { pieces },
    pieceFeatures: new Map(),
  } as unknown as ShirtFixture;
  const guide = {
    id: 'mark',
    name: 'mark',
    stations: 3,
    a: { pieceId: 'facing', points: [pt(0, 1), pt(0, 0)] },
    b: { pieceId: 'shell', points: [pt(0.7, 1), pt(0.7, 0)] },
  };
  const make = (pieceId: string, fitSewingSamples: ShirtPoint[], walkBackward = false) =>
    ({ pieceId, fitSewingSamples, walkBackward }) as unknown as ShirtSide;
  const take = (pieceId: string, points: ShirtPoint[], backward: boolean) =>
    make(pieceId, points, backward);
  const x = pt(70, 80),
    end = pt(100, 80);
  const strip = make('band', [pt(0, 0), pt(100, 0)]);
  for (const rev of [false, true]) {
    const shell = make('shell', [pt(0, 80), x], rev);
    const facing = make('facing', [pt(0, 80), pt(30, 80)], rev);
    const [sideA, next] = rev ? [facing, shell] : [shell, facing];
    const waist = { sideA, sideATail: [next], sideB: strip } as unknown as ShirtSeam;
    const free = new Map([[shell, { to: end }]]);
    const match = coverAcrossFacing(f, waist, guide, free, take);
    expect(match?.direction).toBe(rev ? 'reversed' : 'same');
    expect(match?.sideA.fitSewingSamples).toEqual([x, end]);
    expect(match?.sideB).toBe(facing);
    expect(coverAcrossFacing(f, waist, guide, new Map(), take)).toBeUndefined();
    expect(
      coverAcrossFacing(f, waist, guide, new Map([[shell, { to: pt(79, 80) }]]), take),
    ).toBeUndefined();
    expect(
      coverAcrossFacing(f, waist, guide, new Map([[shell, { from: x, to: end }]]), take),
    ).toBeUndefined();
    expect(
      coverAcrossFacing(
        f,
        waist,
        { ...guide, b: { ...guide.b, points: [...guide.b.points].reverse() } },
        free,
        take,
      ),
    ).toBeUndefined();
  }
});

it('shares the interior holes of a turned end but stops exactly at its corner', () => {
  const panel = (pieceId: string, sewingPath: ShirtPoint[]) => ({
    pieceId,
    cutStations: sewingPath,
    sewingPath,
  });
  const piece = (id: string, length: number) => panel(id, [pt(0, 0), pt(length, 0)]);
  const short = piece('base', 25),
    band = piece('binding', 25);
  const close = pairSewingPaths({ a: { spans: [short] }, b: { spans: [band] } });
  if (close.status !== 'matched') throw Error('short end');
  const join = pairSewingPaths({
    a: { spans: [piece('lining', 53)] },
    b: { spans: [panel('binding', [pt(0, 0), pt(25, 0), pt(25, 28)])] },
  });
  if (join.status !== 'matched') throw Error('turned strip');
  const plan = sharedFacingGrid(short.sewingPath, close, join, true);
  expect(plan?.pairs.map((p) => p.b.pointMm)).toEqual([pt(0, 0), pt(13.25, 0), pt(25, 0)]);
  expect(plan?.pairs.map((p) => p.a.arcMm)).toEqual([0, 13.25, 25]);
  expect(plan?.chainMetrics.weightsM.reduce((a, b) => a + b)).toBeCloseTo(0.025, 9);
  expect(sharedFacingGrid(short.sewingPath, close, join)).toBeUndefined();
  const outer = piece('outer', 25.02);
  const surface = pairSewingPaths({ a: { spans: [outer] }, b: { spans: [short] } });
  if (!plan || surface.status !== 'matched') throw Error('missing facing');
  const top = sharedFacingGrid(outer.sewingPath, surface, plan);
  expect(top?.pairs.map((p) => p.b.pointMm)).toEqual(plan.pairs.map((p) => p.a.pointMm));
  expect(top?.pairs.at(-1)?.a.arcMm).toBeCloseTo(25.02);
  expect(sharedFacingGrid(outer.sewingPath, surface, join)).toBeUndefined();
  const reversed = { ...join, pairs: [...join.pairs].reverse() };
  expect(sharedFacingGrid(short.sewingPath, close, reversed, true)).toEqual(plan);
  const shifted = {
    ...join,
    pairs: join.pairs.map((p, i) => (i !== 1 ? p : { ...p, b: { ...p.b, pointMm: pt(13.25, 2) } })),
  };
  expect(sharedFacingGrid(short.sewingPath, close, shifted, true)).toBeUndefined();
});

it('stays on the requested base even if the facing is first in sewing order', () => {
  const other = { strip, host: pt(16, 11), pieceId: 'second' };
  const reverse = { ...seam, sideA: seam.sideB, sideB: seam.sideA };
  for (const join of [seam, reverse]) {
    const path = crossingAt([station, other], join, hem, stitches, other.pieceId)!;
    expect(path.pieceId).toBe(other.pieceId);
    expect(path.b).toEqual([other.host, pt(16, 43)]);
    expect(crossingAt([station], join, hem, stitches, other.pieceId)).toBeUndefined();
    expect(crossingAt([station, other], join, hem, stitches, 'unknown')).toBeUndefined();
    expect(crossingAt([other, other], join, hem, stitches, other.pieceId)).toBeUndefined();
  }
});

it('follows existing topstitch holes only when both the end and all intermediate stitches fit', () => {
  const match = crossingAt([station], seam, hem, stitches)!;
  const holes = [pt(4, 41.1), pt(4, 30.4), pt(4, 19.7), host];
  expect(followTopstitch(match, holes)?.b).toEqual([host, holes[0]]);
  expect(match.b.at(-1)).toEqual(pt(4, 41));
  expect(followTopstitch(match, holes.slice(1))).toBeUndefined();
  expect(followTopstitch(match, [holes[0]!, ...holes.slice(2)])).toBeUndefined();
  expect(followTopstitch(match, [...holes, pt(4, 41.2)])).toBeUndefined();
  expect(followTopstitch(match, [pt(4, 42), ...holes.slice(1)])).toBeUndefined();
});

it('starts a turn with its support only when every pair of segments runs in the same direction', () => {
  const mesh = {
    vertices: [
      [0, 0, 1],
      [0, -2, 1],
      [1, -4, 1],
      [2, 0, 4],
      [2, -3, 5],
      [2, -4, 4],
    ].map((world) => ({ world })),
  } as unknown as Parameters<typeof alignedTurn>[0];
  const end = (i: number, mix = 0) =>
    ({
      vertices: [i, i + 1, i + 2],
      weights: [1 - mix, mix, 0],
    }) as Parameters<typeof alignedTurn>[1][number]['a'];
  const start = { a: end(0), b: end(3) };
  const middle = { a: end(1), b: end(3, 0.6) };
  const last = { a: end(2), b: end(3, 1) };
  expect(alignedTurn(mesh, [start, middle, last])).toBe(true);
  expect(alignedTurn(mesh, [start])).toBe(false);
  expect(alignedTurn(mesh, [start, middle, { ...last, b: start.b }])).toBe(false);
  expect(alignedTurn(mesh, [start, middle, { ...last, a: middle.a }])).toBe(false);
});

it('reuses facing holes on the same line in either traversal, keeping the curved cover length', () => {
  const panel = (pieceId: string, sewingPath: ShirtPoint[]) => ({
    pieceId,
    cutStations: sewingPath,
    sewingPath,
  });
  const piece = (id: string, length: number) => panel(id, [pt(0, 0), pt(length, 0)]);
  const curve = [pt(2, 0), pt(2, 9), pt(18, 9)];
  const facing = piece('facing', 25);
  const cover = pairSewingPaths({ a: { spans: [panel('cover', curve)] }, b: { spans: [facing] } });
  if (cover.status !== 'matched') throw Error('cover');
  for (const reverse of [false, true]) {
    const join = pairSewingPaths({
      a: { spans: [piece('band', 53)] },
      b: { spans: [facing, piece('side', 28)] },
      direction: reverse ? 'reversed' : 'same',
    });
    if (join.status !== 'matched') throw Error('join');
    const before = JSON.stringify(join);
    const plan = sharedFacingGrid(reverse ? [...curve].reverse() : curve, cover, join)!;
    const holes = join.pairs.filter((p) => p.b.pieceId === 'facing').map((p) => p.b.pointMm);
    if (reverse) holes.reverse();
    expect(plan.pairs.map((p) => p.b.pointMm)).toEqual(holes);
    expect(plan.pairs[1]!.a.pointMm.x).toBeCloseTo(2 + holes[1]!.x - 9);
    expect(plan.pairs[1]!.a.arcMm).toBeCloseTo(holes[1]!.x);
    expect(plan.pairs[1]!.b.spanArcMm).toBeCloseTo(holes[1]!.x);
    expect(plan.chainMetrics.lengthsM).toEqual(cover.chainMetrics.lengthsM);
    expect(plan.chainMetrics.weightsM.reduce((a, b) => a + b)).toBeCloseTo(0.025, 9);
    expect(cover.pairs[1]!.b.arcMm).toEqual(12.5);
    expect(JSON.stringify(join)).toEqual(before);
    expect(sharedFacingGrid(curve.slice(1), cover, join)).toBeUndefined();
    const repeated = join.pairs.find((p) => p.b.pieceId === 'facing')!;
    expect(
      sharedFacingGrid(curve, cover, { ...join, pairs: [...join.pairs, repeated] }),
    ).toBeUndefined();
  }
});
