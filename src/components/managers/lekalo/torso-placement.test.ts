import { it, expect } from 'vitest';
import { layPanels, layoutSchema, moveWrappedPanel, restoredPanelLayout } from './torso-placement';
import type { ShirtPlacement } from './simulation';

const flat: ShirtPlacement[] = ['first', 'second', 'third'].map((pieceId) => ({
  pieceId,
  sourceOriginM: [0, 0, 0],
  translationM: [0, 0, 0],
  rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
}));
const ranges = flat.map(({ pieceId }, vertexOffset) => ({ pieceId, vertexOffset, vertexCount: 1 }));
const layout = layoutSchema.parse({
  arms: [],
  steps: [
    { kind: 'align', piece: 'first', together: ['second'], blendY: [0, 1], liftM: 1, depthM: 0 },
    {
      kind: 'arc',
      piece: 'second',
      together: ['first'],
      radiansPerM: 1,
      radiusXM: 1,
      radiusZM: 1,
      depthScale: 1,
      liftM: 1,
      baseZM: 0,
      centreZM: 0,
    },
    {
      kind: 'bend',
      piece: 'third',
      blendY: [1, 0],
      liftM: 1,
      quarterArcM: 1,
      radiusXM: 2,
      radiusZM: 1,
      centreZM: 0,
    },
  ],
});
it('restores only missing stitches on the same pair and accepts an empty list', () => {
  const stage = {
    seam: 'outer',
    first: 'alpha',
    second: 'beta',
    liftM: 0,
    depthM: 0,
    sewingFrames: {},
  };
  const old = { ...layout, stage };
  const stitches = [[0.35, 0.52]];
  const base = layoutSchema.parse({ ...layout, stage: { ...stage, returnStitches: stitches } });
  expect(restoredPanelLayout(old, base)?.stage?.returnStitches).toEqual(stitches);
  const empty = { ...layout, stage: { ...stage, returnStitches: [] } };
  expect(restoredPanelLayout(empty, base)?.stage?.returnStitches).toEqual([]);
  const changed = { ...layout, stage: { ...stage, second: 'gamma' } };
  expect(restoredPanelLayout(changed, base)).toBe(changed);
  for (const outside of [-1, 0, 1, 2]) {
    const bad = { ...stage, returnStitches: [[outside, 0.5]] };
    expect(layoutSchema.safeParse({ ...layout, stage: bad }).success).toBe(false);
  }
});

it('restores missing mesh regions but keeps an empty set and rejects reversed bounds', () => {
  const stage = {
    seam: 'join',
    first: 'alpha',
    second: 'beta',
    liftM: 0,
    depthM: 0,
    sewingFrames: {},
  };
  const saved = { ...layout, stage };
  const region = { kind: 'rectangle', from: [0, 0], to: [1, 0.5] };
  const meshDetail = { beta: { edgeScale: 0.5, region } };
  const source = layoutSchema.parse({ ...saved, meshDetail });
  expect(restoredPanelLayout(saved, source)?.meshDetail).toEqual(meshDetail);
  expect(restoredPanelLayout({ ...saved, meshDetail: {} }, source)?.meshDetail).toEqual({});
  region.from = [0, 1];
  expect(layoutSchema.safeParse({ ...saved, meshDetail }).success).toBe(false);
});

it('restores a missing split on the same pair only and respects a removed split', () => {
  const stage = {
    seam: 'join',
    first: 'alpha',
    second: 'beta',
    liftM: 0,
    depthM: 0,
    sewingFrames: {},
  };
  const unit = {
    neckline: ['start', 'middle', 'end'].map((label) => ({ piece: label, seam: label, label })),
    splitPaths: [3, 5],
    tableOffsetsMm: [0, 1, 2, 3],
    leafOffsetM: 0.01,
  };
  const source = layoutSchema.parse({ ...layout, stage: { ...stage, unit } });
  const restore = (saved: typeof stage & { unit?: null }) =>
    restoredPanelLayout({ ...layout, stage: saved }, source)?.stage?.unit;
  expect(restore(stage)).toEqual(unit);
  expect(restore({ ...stage, unit: null })).toBeNull();
  expect(restore({ ...stage, first: 'other' })).toBeUndefined();
  expect(restore({ ...stage, seam: 'elsewhere' })).toBeUndefined();
  for (const partial of [{ splitPaths: [3] }, { neckline: unit.neckline.slice(1) }]) {
    const bad = { ...stage, unit: { ...unit, ...partial } };
    expect(layoutSchema.safeParse({ ...layout, stage: bad }).success).toBe(false);
  }
});

it('moves the existing curved surface rigidly with the edited frame without touching neighbours', () => {
  const world = new Float32Array([0, 0, 0, 1, 1, 0, 2, 5, 0, 1, 3, 6, 0, 0, 1, 7]);
  const range = { vertexOffset: 1, vertexCount: 2 };
  const initial = flat[0]!;
  const changed: ShirtPlacement = {
    ...initial,
    translationM: [1, 2, 1],
    rotationRowMajor: [0, -1, 0, 1, 0, 0, 0, 0, 1],
  };
  const before = world.slice();
  moveWrappedPanel(world, range, initial, changed);
  expect([...world]).toEqual([0, 0, 0, 1, 1, 3, 3, 5, 0, 2, 4, 6, 0, 0, 1, 7]);
  moveWrappedPanel(world, range, changed, initial);
  expect(world).toEqual(before);
});

const pose = () => new Float32Array([0, 1, 1, 1, 0, 0, 0, 0, 1, 0, 0, 1]);

it('applies ordered layout by ID while preserving fixed points and unassigned rigid positions', () => {
  const world = pose();
  layPanels(world, ranges, flat, flat, undefined);
  expect(world).toEqual(pose());
  layPanels(world, ranges, flat, flat, layout);
  expect([...world.slice(0, 8)]).toEqual([0, 2, 0, 1, 0, 1, -1, 0]);
  expect(world[8]).toBe(2);
  expect(world[9]).toBe(1);
  expect(world[11]).toBe(1);
});
it('keeps linked plies together when a manual placement overrides one', () => {
  const moved = structuredClone(flat);
  moved[1] = { ...moved[1]!, translationM: [1, 0, 0] };
  const world = pose();
  layPanels(world, ranges, moved, flat, layout);
  expect(world.slice(0, 8)).toEqual(pose().slice(0, 8));
  expect(world[8]).toBe(2);
});
it('rejects a collapsed blend interval before fitting', () => {
  expect(() =>
    layoutSchema.parse({ arms: [], steps: [{ ...layout.steps[0], blendY: [1, 1] }] }),
  ).toThrow();
});
