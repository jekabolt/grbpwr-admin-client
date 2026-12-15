import { expect, it } from 'vitest';
import type { ShirtFixture, ShirtPoint, ShirtSeam, ShirtSide } from './fixture';
import { coverAcrossFacing, crossingAt, startsOnSeam } from './sheet-band-stitches';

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
