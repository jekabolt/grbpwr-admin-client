import { expect, it } from 'vitest';
import type { ShirtFixture } from './fixture';
import type { ShirtPlacement } from './simulation';
import { bandRoute, bandSection, turnSheetBands, wrappedEnd } from './sheet-band-start';

it('develops the two straight runs and the bend with one arc length parameter', () => {
  const r = 0.1,
    rail = 0.03,
    gap = 0.003;
  const at = (u: number) => bandSection(u, r, rail, gap);
  expect(at(0)).toEqual({ x: 0, z: -r + gap });
  expect(at(rail).x).toBeCloseTo(rail);
  expect(at(rail + (r * Math.PI) / 2).x).toBeCloseTo(rail + r - gap);
  expect(at(rail + (r * Math.PI) / 2).z).toBeCloseTo(0);
  expect(at(2 * rail + r * Math.PI).x).toBeCloseTo(0);
  expect(at(2 * rail + r * Math.PI).z).toBeCloseTo(r - gap);
});

function trial(
  edit?: (f: ShirtFixture, placements: ShirtPlacement[]) => void,
  obstruction = false,
) {
  const ids = ['x', 'x2', 'y', 'y2', 'front', 'left', 'right'];
  const count = 42;
  const ranges = ids.map((pieceId, i) => ({
    pieceId,
    vertexOffset: i * count,
    vertexCount: count,
  }));
  const places = ids.map((pieceId) => ({
    pieceId,
    sourceOriginM: [0, 0, 0],
    translationM: [0, 0, 0],
    rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  })) as ShirtPlacement[];
  const actual = structuredClone(places);
  const pts = (x: number) => [
    { x: 0, y: 0 },
    { x, y: 0 },
  ];
  const a = pts(-260),
    b = pts(260);
  const seams = [
    {
      id: 'sx',
      operationNumber: 1,
      direction: 'same',
      sideA: { pieceId: 'x' },
      sideB: { pieceId: 'x2' },
    },
    {
      id: 'sy',
      operationNumber: 2,
      direction: 'same',
      sideA: { pieceId: 'y' },
      sideB: { pieceId: 'y2' },
    },
    ...[a, b].map((fitSewingSamples, i) => ({
      id: i ? 'by' : 'ax',
      operationNumber: 3 + i,
      direction: 'same',
      sideA: { pieceId: i ? 'y' : 'x', fitSewingSamples },
      sideB: { pieceId: i ? 'right' : 'left' },
      sideBTail: [{ pieceId: 'front' }],
    })),
  ];
  const iron = {
    upper: { pieceId: 'x', points: a, kind: 'area' },
    lower: { pieceId: 'x2', points: a, kind: 'area' },
    side: 1,
  };
  const irons = [{ id: 'press-sx', iron }];
  const presses = [
    { id: 'press-sx', ...iron },
    { id: 'else', upper: { pieceId: 'front' }, lower: { pieceId: 'left' }, side: 1 },
  ];
  const f = {
    pieces: ids.map((pieceId) => ({ pieceId, sourceCenterMm: { x: 0, y: 0 } })),
    sheetLayers: {
      card: {
        seams: [
          { seam_key: 'sx', turnUnderAt: 'ax', status: 'confirmed' },
          { seam_key: 'sy', turnUnderAt: 'by', status: 'confirmed' },
        ],
      },
      stackedEdges: [
        { seamId: 'sx', upper: 'x', lower: 'x2', pressed: true },
        { seamId: 'sy', upper: 'y', lower: 'y2', pressed: false },
      ],
      rearJunction: { seams },
      edgeSections: new Map([
        [a, {}],
        [b, {}],
      ]),
      irons,
    },
    layerPresses: presses,
    authoredPatternMarks: structuredClone(irons),
    seams: [...seams],
  } as unknown as ShirtFixture;
  const world = new Float32Array(ids.length * count * 4);
  const raw: number[] = [];
  const faces = [];
  for (const [k, id] of ids.entries()) {
    const sign = k < 2 ? -1 : 1;
    const t = k * count;
    for (let i = 0; i < count; i++) {
      const x = sign * (i === 1 ? -6 : Math.floor(i / 2) * 13);
      const y = (i % 2) * 24;
      raw.push(x, y);
      world.set(
        [
          id === 'right' ? -0.1 : 0.1,
          k < 4 ? 1.1 + y / 1000 : 1,
          k >= 5 ? -0.15 : k % 2 ? 0.15 : 0.153,
          1,
        ],
        4 * (t + i),
      );
      if (i < count - 2) faces.push([t + i, t + i + 1, t + i + 2] as const);
    }
  }
  const original = world.slice();
  edit?.(f, actual);
  const body = Float32Array.of(0, 1, 0, obstruction ? 0.082 : 0.01, 1.01, 0, 0, 1.02, 0);
  const out = turnSheetBands(
    f,
    actual,
    places,
    ranges,
    body,
    Uint32Array.of(0, 1, 2),
    raw,
    world,
    faces,
  );
  return { world, original, presses, out };
}

it('turns the free edge down and changes only the prepared sign of the original iron', () => {
  const { world, original, presses, out } = trial();
  expect(world[1]).toBeGreaterThan(world[5]!);
  expect(world[2]).toBeLessThan(0);
  expect(world[40 * 4 + 2]).toBeGreaterThan(0);
  expect(world.slice(4 * 4 * 42)).toEqual(original.slice(4 * 4 * 42));
  expect(presses[0]!.side).toBe(1);
  expect(out?.[0]?.side).toBe(-1);
  expect(out?.[1]).toBe(presses[1]);
});

it('leaves old, incomplete, obstructed and edited projects exactly as they are', () => {
  for (const { world, original, presses, out } of [
    trial((f) => {
      f.sheetLayers!.card!.seams[1]!.turnUnderAt = undefined;
    }),
    trial((f) => {
      f.seams.shift();
    }),
    trial((_, p) => {
      p[0] = { ...p[0]!, translationM: [0, 0, 0.01] };
    }),
    trial((f) => {
      f.authoredPatternMarks![0]!.iron!.side = -1;
    }),
    trial(undefined, true),
  ]) {
    expect(out).toBe(presses);
    expect(world).toEqual(original);
  }
});

it('continues the underlap by arc length past centre front and leaves the back untouched', () => {
  const shape = bandRoute(
    [
      [0, -0.07],
      [0, 0.1],
      [0.14, 0],
    ],
    0.43,
    0.053,
    -0.18,
    0.2,
    0,
  );
  expect(shape).toBeDefined();
  const { straight, radius } = shape!;
  expect(straight).toBeGreaterThan(0);
  const half = Math.PI * radius + 2 * straight;
  expect(half).toBeCloseTo(0.43, 9);
  const tip = (d: number, outside: boolean) =>
    wrappedEnd(d, radius, straight, false, outside ? 0.023 : 0, 0.032);
  expect(tip(0, true)).toEqual(tip(0, false));
  expect(tip(half, false).x).toBeCloseTo(0, 9);
  expect(tip(half + 0.053, false).x).toBeCloseTo(-tip(half - 0.053, false).x, 9);
  expect(tip(half, true).z).toBeGreaterThan(tip(half, false).z);
});

it('declines an overlap without space, a measured extension or a body section', () => {
  expect(bandRoute([[0.3, 0]], 0.35, 0.07, -0.18, 0.18, 0)).toBeUndefined();
  expect(bandRoute([[0, 0]], 0.35, 0, -0.18, 0.18, 0)).toBeUndefined();
  expect(bandRoute([], 0.35, 0.07, -0.18, 0.18, 0)).toBeUndefined();
});

it('moves both layers of the cover forward at the fastening and keeps their gap', () => {
  for (const straight of [0, 0.013, 0.06]) {
    const r = 0.13,
      width = 0.034,
      rise = 0.038;
    const run = Math.PI * r + 2 * straight;
    const at = (u: number, inside: boolean, dz: number) =>
      wrappedEnd(u, r, straight, inside, dz, width);
    for (const inside of [false, true]) {
      expect(at(width, inside, rise)).toEqual(at(width, inside, 0));
      expect(at(run, inside, rise).z - at(run, inside, 0).z).toBeCloseTo(rise, 8);
      expect(at(run, inside, rise).x).toBeCloseTo(0, 9);
    }
    const before = at(run, false, 0).z - at(run, true, 0).z;
    expect(at(run, false, rise).z - at(run, true, rise).z).toBeCloseTo(before, 8);
  }
});
