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

function setup(mode = '') {
  const ids = ['a', 'b', 'c', 'd', 'e'];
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
  const copy = world.slice();
  const obstacle = mode === 'obstacle' ? -0.1 : 0;
  startRearCorners(
    fixture,
    placed,
    placements,
    ranges,
    Float32Array.of(0, 0, obstacle, 0.01, 0.02, obstacle, 0.025, 0.01, obstacle),
    Uint32Array.of(0, 1, 2),
    [],
    world,
    [
      [0, 1, 2],
      [1, 3, 2],
      [1, 4, 3],
      [5, 6, 7],
      [6, 8, 7],
      [6, 9, 8],
    ],
  );
  return { world, copy };
}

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
