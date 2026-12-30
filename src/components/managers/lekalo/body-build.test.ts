import { describe, expect, it, vi } from 'vitest';
import { createBodyBuild } from './body-build';
import { sameSlab, SLAB_POINTS, sliceBody, zoneOfPiece } from './body-build-slices';
import { bodyTimeline, flightDelays, flightOf } from './body-build-timeline';

/** A closed box standing on the floor. */
function box(width: number, height: number, depth: number) {
  const [x, z] = [width / 2, depth / 2];
  const positions = new Float32Array(
    [0, height].flatMap((y) => [-x, y, -z, x, y, -z, x, y, z, -x, y, z]),
  );
  const sides = [0, 1, 2, 3].flatMap((a) => {
    const b = (a + 1) % 4;
    return [a, b, b + 4, a, b + 4, a + 4];
  });
  const indices = new Uint32Array([...sides, 0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7]);
  return { positions, indices } as never;
}

const step = (name: string) => ({ displayMesh: { name } });
function setup(over: Record<string, unknown> = {}) {
  let clock = 0;
  const parts = {
    createUniformHeightDisplay: () => ({ mesh: { name: 'height' } }),
    buildProxyRuntime: async () => step('waist'),
    buildBetaShapeRuntime: async () => ({ fkProxyRuntime: step('shape') }),
    buildFullBodyLocalFkDisplayV4: async () => step('pose'),
    buildFullBodyLiveFkSessionV5: async () => 'session',
    buildAnalyticalSurface: async () => 'surface',
    ...over,
  };
  const body = createBodyBuild(parts as never, () => (clock += 1000));
  return { body, run: body.dependencies as unknown as Record<string, (o: unknown) => unknown> };
}

describe('body build', () => {
  it('hands every result on unchanged and reports the body of each step', async () => {
    const waist = step('waist');
    const { body, run } = setup({ buildProxyRuntime: async () => waist });
    const heard = vi.fn();
    body.subscribe(heard);
    run.createUniformHeightDisplay!({ frame: {} });
    expect(await run.buildProxyRuntime!({})).toBe(waist);
    await run.buildBetaShapeRuntime!({ waistHipRuntime: waist });
    body.shown();
    expect(body.read()!.shownAt).toBeNull();
    await run.buildFullBodyLocalFkDisplayV4!({});
    expect(Object.keys(body.read()!.steps)).toEqual(['height', 'waist', 'shape', 'pose']);
    body.shown();
    expect(body.read()!.shownAt).not.toBeNull();
    expect(heard).toHaveBeenCalledTimes(5);
  });

  it('keeps the waist body when the shape step has none of its own', async () => {
    const { body, run } = setup({ buildBetaShapeRuntime: async () => null });
    run.createUniformHeightDisplay!({ frame: {} });
    await run.buildBetaShapeRuntime!({ waistHipRuntime: step('waist') });
    expect(body.read()!.steps.shape!.mesh).toEqual({ name: 'waist' });
  });

  it.each(['buildProxyRuntime', 'buildAnalyticalSurface', 'buildFullBodyLiveFkSessionV5'])(
    'passes the error of %s on and marks the build failed',
    async (name) => {
      const reason = new Error('no');
      const { body, run } = setup({ [name]: () => Promise.reject(reason) });
      run.createUniformHeightDisplay!({ frame: {} });
      await expect(run[name]!({})).rejects.toBe(reason);
      expect(body.read()!.failed).toBe(true);
    },
  );

  it('ignores what a replaced build still returns', async () => {
    let settle: (value: unknown) => void = () => {};
    let fail: (reason: unknown) => void = () => {};
    const { body, run } = setup({
      buildProxyRuntime: () => new Promise((resolve) => (settle = resolve)),
      buildAnalyticalSurface: () => new Promise((_, reject) => (fail = reject)),
    });
    run.createUniformHeightDisplay!({ frame: {} });
    const late = run.buildProxyRuntime!({});
    const lost = run.buildAnalyticalSurface!({});
    run.createUniformHeightDisplay!({ frame: {} });
    settle(step('old'));
    fail(new Error('aborted'));
    await late;
    await expect(lost).rejects.toThrow('aborted');
    expect(body.read()).toMatchObject({ run: 2, failed: false });
    expect(body.read()!.steps.waist).toBeUndefined();
  });
});

describe('body slabs', () => {
  it('cuts a body into level slabs that keep its outline', () => {
    const slabs = sliceBody(box(0.3, 1.8, 0.2), 60);
    expect(slabs).toHaveLength(60);
    for (const { points, normals } of slabs) {
      expect(points).toHaveLength(SLAB_POINTS);
      expect(Math.max(...points.map(([x]) => x))).toBeCloseTo(0.15);
      expect(normals.flat().every(Number.isFinite)).toBe(true);
    }
    expect(slabs[0]!.zone).toBe('legs');
    expect(slabs.at(-1)!.zone).toBe('head');
  });

  it('finds the same slab in the next body', () => {
    const before = sliceBody(box(0.3, 1.8, 0.2), 60);
    const after = sliceBody(box(0.34, 1.8, 0.2), 60);
    expect(sameSlab(before)(after[7]!, after)).toBe(before[7]);
  });

  it('lets a back come with the first part it touches and a front with the last', () => {
    const torso = { low: 0.8, high: 1.5, x: 0 };
    expect(zoneOfPiece({ ...torso, behind: true }, 1.8)).toBe('waist');
    expect(zoneOfPiece({ ...torso, behind: false }, 1.8)).toBe('chest');
    expect(zoneOfPiece({ low: 0.1, high: 1, x: 0.05, behind: false }, 1.8)).toBe('legs');
    expect(zoneOfPiece({ low: 0.9, high: 1.4, x: 0.4, behind: false }, 1.8)).toBe('arms');
  });
});

describe('body timeline', () => {
  const state = (over: object) =>
    ({
      run: 1,
      startedAt: 0,
      frame: {},
      steps: {},
      failed: false,
      shownAt: null,
      ...over,
    }) as never;
  const at = (seconds: number) => ({ at: seconds * 1000, mesh: {} });

  it('fills zones in the order the build measures them', () => {
    const half = bodyTimeline(state({ steps: { waist: at(1) } }), 2000, false);
    expect(half).toMatchObject({ live: 'chest', liveSince: 1, arrived: Infinity });
  });

  it('closes everything the moment the finished body is drawn', () => {
    const steps = { waist: at(1), shape: at(2), pose: at(2.1) };
    const { ends, live } = bodyTimeline(state({ steps, shownAt: 2200 }), 2300, false);
    expect(Math.max(...Object.values(ends))).toBeLessThanOrEqual(2.2);
    expect(live).toBeNull();
  });

  it('lands every flight soon after the body and jumps without motion', () => {
    expect(flightOf(Infinity, 0, 50, Infinity, false)).toBe(0);
    expect(flightOf(3, 0.28, 3.21, 3, false)).toBe(1);
    expect(flightOf(3, 0.28, 3, Infinity, true)).toBe(1);
  });

  it('sends the backs first', () => {
    const piece = { zone: 'chest' as const, low: 1 };
    const delays = flightDelays([
      { ...piece, id: 'front', behind: false },
      { ...piece, id: 'back', behind: true },
    ]);
    expect(delays.get('back')).toBe(0);
    expect(delays.get('front')).toBeGreaterThan(0);
  });
});
