import { expect, it } from 'vitest';
import type { ShirtFixture } from './fixture';
import type { ShirtPlacement } from './simulation';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import { cornerSection, startRearCorners } from './sheet-corner-start';

it('keeps the original run on the arc and its tangent, with no change past the turn', () => {
  const r = 0.06,
    first = r + SELF_GAP,
    tangent = (r * Math.PI) / 2;
  for (const run of [0, r / 2, r, tangent, tangent + r / 2]) {
    const p = cornerSection(first - run, r, SELF_GAP);
    const length =
      p.advance >= r ? tangent + p.advance - r : r * Math.atan2(first - p.x, r - p.advance);
    expect(length).toBeCloseTo(run, 12);
    expect(p.x).toBeGreaterThanOrEqual(SELF_GAP);
  }
  expect(cornerSection(first + r, r, SELF_GAP)).toEqual({ x: first + r, advance: 0 });
});

function setup(mode = '', turn = false, shift = false) {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  if (turn) ids.push('f');
  const ranges = ids.map((pieceId, i) => ({ pieceId, vertexOffset: i * 5, vertexCount: 5 }));
  const placements = ids.map((pieceId) => ({
    pieceId,
    translationM: [0, 0, 0],
    sourceOriginM: [0, 0, 0],
    rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  })) as ShirtPlacement[];
  const placed = structuredClone(placements);
  if (mode === 'moved') placed[2] = { ...placed[2]!, translationM: [0, 0.01, 0] };
  const units = new Map([
    ['a', ['a', 'c']],
    ['b', ['b', 'd']],
  ]);
  const seams = [{ id: 'join', sideA: {}, sideB: {}, direction: 'same' }];
  const fixture = {
    sheetLayers: { rearJunction: { units, seams } },
    seams: mode === 'skip' ? [] : mode === 'change' ? [{ ...seams[0], sideA: {} }] : seams,
    layerByPiece: mode === 'layer' ? new Map([['c', 1]]) : undefined,
    pieceHolds: mode === 'pin' ? { a: {} } : undefined,
  } as unknown as ShirtFixture;
  const world = new Float32Array(
    ids.flatMap((id, i) => {
      const sign = i % 2 ? -1 : 1;
      const min = i >= 2 ? 0.08 : -0.035;
      const max = mode === 'coarse' || i >= 2 ? 0.17 : -0.01;
      const z = i === 4 ? 0.18 : -0.14 - i * 0.005;
      return [
        min * sign,
        0,
        z,
        1,
        max * sign,
        0,
        z,
        1,
        max * sign,
        0.04,
        z,
        1,
        (i >= 2 ? 0.1 : 0.04) * sign,
        0.04,
        z,
        1,
        (i >= 2 ? 0.1 : 0.04) * sign,
        0,
        z,
        1,
      ];
    }),
  );
  const faces: [number, number, number][] = [
    [0, 1, 2],
    [1, 3, 2],
    [1, 4, 3],
    [5, 6, 7],
    [6, 8, 7],
    [6, 9, 8],
  ];
  const flat = new Float64Array(world.length / 2);
  if (turn) {
    const fronts = ['e', 'f'].map((pieceId, j) => {
      const start = ranges[4 + j]!.vertexOffset;
      const pts = [
        [18, 30],
        [-5, 0],
        [42, -60],
        [22, -5],
        [12, 3],
      ] as const;
      const point = (i: number) => ({ x: pts[i]![0], y: pts[i]![1] });
      pts.forEach(([x, y], i) => {
        flat.set([x, y], (start + i) * 2);
        world.set([(j ? -x : x) / 1000, y / 1000, 0.18 + j * 0.04, 1], (start + i) * 4);
      });
      for (const [a, b, c] of [
        [0, 1, 4],
        [4, 1, 2],
        [4, 2, 3],
        [0, 4, 3],
      ] as const)
        faces.push([start + a, start + b, start + c]);
      return { pieceId, tip: point(1), top: point(0), foot: point(2) };
    });
    Object.assign(fixture.sheetLayers!.rearJunction!, { fronts });
    if (mode === 'absent') flat[52] = 0;
    if (mode === 'manual') Object.assign(fixture, { authoredPins: [{ pieceId: 'e', points: [] }] });
  }
  if (shift) {
    const pocketOffsets = new Map([['c', { x: -SELF_GAP, y: SELF_GAP / 2 }]]);
    Object.assign(fixture.sheetLayers!.rearJunction!, { pocketOffsets });
    faces.push([10, 11, 12], [10, 12, 13]);
  }
  const copy = world.slice();
  const obstacle = mode === 'obstacle' ? -0.1 : mode === 'front' ? 0.178 : 0;
  startRearCorners(
    fixture,
    placed,
    placements,
    ranges,
    Float32Array.of(
      0,
      0,
      obstacle,
      0.01,
      0.02,
      obstacle,
      0.025,
      0.01,
      obstacle,
      ...(mode === 'wall' ? [0.105, 0, -0.15, 0.108, 0.02, -0.15, 0.11, 0, -0.15] : []),
    ),
    Uint32Array.of(0, 1, 2, ...(mode === 'wall' ? [3, 4, 5] : [])),
    flat,
    world,
    faces,
  );
  return { world, copy };
}

it('moves the entire wall in its plane only when the path is clear and the layout untouched', () => {
  const { world, copy } = setup('', false, true);
  for (let i = 40; i < 60; i += 4) {
    expect(world[i]).toBeCloseTo(copy[i]! - SELF_GAP, 7);
    expect(world[i + 1]).toBeCloseTo(copy[i + 1]! + SELF_GAP / 2, 7);
    expect(world[i + 2]).toBe(copy[i + 2]);
  }
  expect(world.slice(60)).toEqual(copy.slice(60));
  for (const reason of ['layer', 'moved', 'manual', 'wall', 'pin', 'skip', 'change']) {
    const { world, copy } = setup(reason, true, true);
    expect(world.slice(40, 80), reason).toEqual(copy.slice(40, 80));
  }
});

it('clears both front tips together, keeping the upper station and far end fixed', () => {
  const { world, copy } = setup('', true);
  for (const i of [20, 22, 25, 27])
    expect(world.slice(4 * i, 4 * i + 4)).toEqual(copy.slice(4 * i, 4 * i + 4));
  for (const i of [21, 26]) {
    expect(world[4 * i]! * (i === 21 ? 1 : -1)).toBeGreaterThanOrEqual(SELF_GAP);
    expect(world[4 * i + 2]!).toBeLessThan(copy[4 * i + 2]!);
  }
});

it('leaves both fronts flat at an obstacle, a missing sewing station or a manual pin', () => {
  for (const mode of ['front', 'absent', 'manual']) {
    const { world, copy } = setup(mode, true);
    expect(world.slice(80), mode).toEqual(copy.slice(80));
  }
});

it('keeps both projecting edges on their own side and leaves the other panels untouched', () => {
  const { world, copy } = setup();
  expect(world[0]).toBeCloseTo(SELF_GAP, 7);
  expect(world[20]).toBeCloseTo(-SELF_GAP, 7);
  expect(world[2]).toBeGreaterThan(copy[2]!);
  expect(world[22]).toBeGreaterThan(copy[22]!);
  expect(world.slice(40)).toEqual(copy.slice(40));
});

it('preserves both flat panels after manual changes, a missing join, a blocked or coarse turn', () => {
  for (const reason of ['layer', 'moved', 'pin', 'skip', 'change', 'coarse', 'obstacle']) {
    const { world, copy } = setup(reason);
    expect(world, reason).toEqual(copy);
  }
});
