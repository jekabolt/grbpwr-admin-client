import { describe, expect, it } from 'vitest';
import { fitPackageMeshCheck } from 'components/managers/lekalo/vendor/lib/cloth/garment-edit/fit-package';
import { beforeRelease, canResumeFolds, foldStart, openedFastening } from './fold-resume';

function state() {
  const scene = {
    body: {
      vertices: [
        [0, 0, 0],
        [1, 1, 1],
      ],
      triangles: [],
    },
    panels: [
      { id: 'sleeve', vertexStart: 0, vertexCount: 3 },
      { id: 'collar', vertexStart: 3, vertexCount: 4 },
    ],
    vertices: Array.from({ length: 7 }, (_, i) => ({
      flat: [i * 0.01, 0] as [number, number],
      world: [i * 0.01, 0, 0] as [number, number, number],
    })),
    fabric: { bodyFriction: 0.23 },
    seams: [
      {
        id: 'arm',
        pairs: [[0, 3]],
        stiffnessNPerM2: 50,
        chainMetrics: { lengthsM: [0.02, 0.02], weightsM: [0.02] },
      },
    ],
    triangles: [
      [0, 1, 2],
      [3, 4, 5],
      [4, 5, 6],
    ],
    foldLines: [{ panels: ['collar'], preFold: true, angle: 170 }],
    closures: [{ a: 3, b: 5 }],
    layerLevels: { sleeve: 0, collar: 1 },
  };
  const fit = { scene, world: new Float32Array(21), body: 'same' };
  const previous = {
    fit,
    groups: [[{ outerVertex: 3, lowerTriangle: [4, 5, 6] }]],
    edgeContact: true,
  };
  const latest = { ...fit, world: fit.world.slice() };
  const next = structuredClone(scene);
  next.vertices[0]!.flat[1] = 0.001;
  next.vertices[0]!.world[1] = 0.001;
  const permitted = () => canResumeFolds(previous, latest, next, fitPackageMeshCheck(scene, next));
  return { scene, latest, previous, next, permitted };
}

describe('replaying a saved release', () => {
  const joints = ['one', 'two', 'three', 'other'].map((id, a) => ({ id, a }));
  const buttons = joints.map(({ id }) => ({ id, initiallyOpen: id === 'other' }));
  const active = [joints[0]!, joints[2]!];
  it('uses the exact mesh anchors in assembly order and leaves unrelated openings alone', () => {
    const before = beforeRelease(buttons, joints, active, ['two']);
    expect(before).toEqual(joints.slice(0, 3));
    expect(before?.[1]).toBe(joints[1]);
    expect(active).toHaveLength(2);
  });
  it('never invents a closed stage from an initial state, a global switch or an ambiguous edit', () => {
    for (const ids of [undefined, [], ['other'], ['missing'], ['one'], ['two', 'other']])
      expect(beforeRelease(buttons, joints, active, ids)).toBeUndefined();
    expect(beforeRelease(buttons, joints, [], ['two'])).toBeUndefined();
    expect(beforeRelease(buttons, active, active, ['two'])).toBeUndefined();
    expect(beforeRelease(buttons, [...joints, joints[1]!], active, ['two'])).toBeUndefined();
    expect(beforeRelease(buttons, joints, active.slice().reverse(), ['two'])).toBeUndefined();
    expect(
      beforeRelease(buttons, joints, [{ id: 'one', a: 12 }, active[1]!], ['two']),
    ).toBeUndefined();
  });
});

describe('releasing a fastening on settled cloth', () => {
  function joined() {
    const { scene, previous } = state();
    const a = { id: 'a', a: 2, b: 4 },
      b = { id: 'b', a: 3, b: 5 };
    const fit = { ...previous.fit, scene: { ...scene, closures: [a, b] } };
    const accepted = { ...previous, fit };
    const next = structuredClone({ ...scene, closures: [a] });
    return { fit, accepted, next, tryOpen: () => openedFastening(accepted, fit, next, fit.body) };
  }
  it('carries only the live pose with unchanged supports and one removed spring', () => {
    const { accepted, fit, next, tryOpen } = joined();
    expect(tryOpen()).toBe(accepted);
    expect(openedFastening(accepted, { ...fit }, next, fit.body)).toBeUndefined();
    expect(openedFastening(accepted, fit, next, 'different')).toBeUndefined();
    expect(openedFastening(accepted, fit, fit.scene, fit.body)).toBeUndefined();
    expect(openedFastening(accepted, fit, { ...next, closures: [] }, fit.body)).toBeUndefined();
    expect(
      openedFastening(
        accepted,
        fit,
        { ...next, closures: [...fit.scene.closures, ...next.closures] },
        fit.body,
      ),
    ).toBeUndefined();
    fit.world[0] = NaN;
    expect(tryOpen()).toBeUndefined();
  });
  it('rejects a changed seam, placement, fabric, remaining fastening or ambiguous id', () => {
    for (const edit of [
      ({ next }: ReturnType<typeof joined>) => {
        next.seams[0]!.pairs[0]![0] = 2;
      },
      ({ next }: ReturnType<typeof joined>) => {
        next.vertices[0]!.world[0] = 1;
      },
      ({ next }: ReturnType<typeof joined>) => {
        next.fabric.bodyFriction = 0.1;
      },
      ({ next }: ReturnType<typeof joined>) => {
        next.closures[0]!.a = 1;
      },
      ({ fit }: ReturnType<typeof joined>) => {
        fit.scene.closures[1]!.id = 'a';
      },
      ({ fit }: ReturnType<typeof joined>) => {
        fit.scene.closures[1]!.id = '';
      },
    ]) {
      const pair = joined();
      edit(pair);
      expect(pair.tryOpen()).toBeUndefined();
    }
  });
});

describe('folded fit after a local contour edit', () => {
  function edited() {
    const { scene, previous: reference, next } = state();
    const current = {
      fit: { scene: next, world: new Float32Array(21).fill(0.02), body: 'same' },
      groups: [...reference.groups, [{ outerVertex: 4, lowerTriangle: [3, 5, 6] }]],
      edgeContact: true,
    };
    const history = { current, reference };
    const live = { ...current.fit, world: current.fit.world.slice() };
    const select = (target: typeof scene) =>
      foldStart(history, live, target, fitPackageMeshCheck(next, target));
    return { scene, history, live, select, next };
  }
  it('starts on the cold pose and keeps exactly its contact set', () => {
    const { previous, latest, next, scene } = state();
    expect(
      foldStart(
        { current: previous, reference: previous },
        latest,
        next,
        fitPackageMeshCheck(scene, next),
      ),
    ).toBe(previous);
    const { select, history, scene: original } = edited();
    const target = structuredClone(original);
    target.vertices[0]!.flat[1] = 0.0007;
    expect(select(target)).toBe(history.reference);
    expect(select(target)?.groups).toHaveLength(1);
    expect(history.current.groups).toHaveLength(2);
  });
  it('keeps only the reference gradient through undo and rejects a corrupt snapshot', () => {
    const { select, history, scene } = edited();
    const load = new Float32Array(4 * scene.vertices.length).fill(1);
    Object.assign(history.reference, { restGradient: load });
    Object.assign(history.current, { restGradient: load.slice().fill(2) });
    expect(select(scene)?.restGradient).toBe(load);
    load[0] = NaN;
    expect(select(scene)).toBeUndefined();
    Object.assign(history.reference, { restGradient: load.slice(1) });
    expect(select(scene)).toBeUndefined();
  });
  it('accepts a true undo but not an unchanged layout', () => {
    const { select, history, scene, next } = edited();
    expect(select(structuredClone(scene))).toBe(history.reference);
    expect(select(structuredClone(next))).toBeUndefined();
  });
  it('will not walk away from the reference through many tiny edits', () => {
    const { select, next } = edited();
    const target = structuredClone(next);
    target.vertices[0]!.flat[1] += 0.001;
    expect(select(target)).toBeUndefined();
  });
  it('checks both the latest contact set and stale live coordinates on undo', () => {
    const { history, select, live, scene } = edited();
    history.current.groups[1]![0]!.lowerTriangle[0] = 1;
    expect(select(scene)).toBeUndefined();
    history.current.groups[1]![0]!.lowerTriangle[0] = 3;
    live.world[2] = 0.1;
    expect(select(scene)).toBeUndefined();
  });
  it('refuses another mannequin or a new seam at the reference', () => {
    const { history, select, scene, next } = edited();
    history.reference = { ...history.reference, fit: { ...history.reference.fit, body: 'other' } };
    expect(select(scene)).toBeUndefined();
    history.reference.fit.body = 'same';
    const target = structuredClone(next);
    target.vertices[0]!.flat[1] = 0.0008;
    history.reference.fit.scene.seams[0]!.pairs[0]![0] = 2;
    expect(select(target)).toBeUndefined();
  });
  it('accepts a small change on a single panel away from the held layers', () => {
    expect(state().permitted()).toBe(true);
  });
  it('accepts recalculated seam lengths and ignores unrelated round-off only', () => {
    const { next, permitted } = state();
    next.vertices[4]!.flat[0] += Number.EPSILON;
    next.vertices[4]!.world[0] += Number.EPSILON;
    Object.assign(next, { meshAudit: { minAngle: 0.23 } });
    next.seams[0]!.chainMetrics.lengthsM[0] += 0.001;
    next.seams[0]!.chainMetrics.weightsM[0] += 0.0005;
    expect(permitted()).toBe(true);
  });
  it('leaves Initial layout cold and refuses a missing or stale pose', () => {
    const { previous, scene, latest, next } = state();
    const check = fitPackageMeshCheck(scene, next);
    expect(canResumeFolds(previous, latest, scene, fitPackageMeshCheck(scene, scene))).toBe(false);
    expect(canResumeFolds(previous, latest, next, undefined)).toBe(false);
    expect(canResumeFolds(undefined, latest, next, check)).toBe(false);
    expect(canResumeFolds(previous, undefined, next, check)).toBe(false);
    latest.world[2] = 0.001;
    expect(canResumeFolds(previous, latest, next, check)).toBe(false);
  });
  const disallow: Record<string, (a: ReturnType<typeof state>) => void> = {
    'body geometry': ({ next }) => (next.body.vertices[1]![2] = 0.5),
    fabric: ({ next }) => (next.fabric.bodyFriction = 0.52),
    'seam properties': ({ next }) => (next.seams[0]!.stiffnessNPerM2 = 100),
    'round-off alone': ({ next }) => (next.vertices[0]!.flat[1] = Number.EPSILON),
    'seam length': ({ next }) => (next.seams[0]!.chainMetrics.lengthsM[0] = 0.03),
    'seam weight topology': ({ next }) => next.seams[0]!.chainMetrics.weightsM.push(0.001),
    'unrelated seam': ({ next, scene }) => {
      for (const s of [next, scene]) s.seams[0]!.pairs = [[3, 4]];
      next.seams[0]!.chainMetrics.lengthsM[0] = 0.021;
    },
    'seam topology': ({ next }) => (next.seams[0]!.pairs[0]![0] = 1),
    'triangle winding': ({ next }) => next.triangles[0]!.reverse(),
    'active crossing': ({ previous }) => (previous.groups[0]![0]!.lowerTriangle[1] = 1),
    'fold angle': ({ next }) => (next.foldLines[0]!.angle = 180),
    'edit on folded panel': ({ next, scene }) => {
      for (const s of [next, scene]) s.foldLines[0]!.panels.push('sleeve');
    },
    'two changed panels': ({ next }) => (next.vertices[4]!.flat[0] += 0.001),
    placement: ({ next }) => (next.vertices[4]!.world[0] += 0.002),
    'layer order': ({ next }) => (next.layerLevels.collar = 8),
    fastening: ({ next }) => (next.closures[0]!.a = 6),
    'distant edit': ({ next }) => (next.vertices[0]!.flat[1] = 0.012),
    'nonfinite coordinate': ({ next }) => (next.vertices[0]!.world[1] = NaN),
    'manual press': ({ next, scene }) => {
      for (const s of [next, scene]) Object.assign(s, { ironPresses: [{ id: 'press' }] });
    },
    holds: ({ next, scene }) => {
      for (const s of [next, scene]) Object.assign(s, { pieceHolds: { sleeve: true } });
    },
  };
  for (const [name, change] of Object.entries(disallow)) {
    it('rebuilds for ' + name, () => {
      const x = state();
      change(x);
      expect(x.permitted()).toBe(false);
    });
  }
});
