import { describe, expect, it } from 'vitest';
import { goldenShirt, manualClock, movePoint, stubTransport } from './garment-edit.test-fixture';
import {
  fitStatusFromLibrary,
  remeshMapProblem,
  type LibraryEditAnswer,
  type LibraryEditContext,
} from './library';
import { createGarmentEditLink } from './link';
import { partMapProblem, type GarmentPartMap } from './part-map';
import {
  fitMeshChange,
  fitScreenState,
  garmentKey,
  isFitStatus,
  isFullResend,
  type FitStatus,
  type GarmentEdit,
} from './protocol';
import sample from './remesh-sleeve.fixture.json';
import realMap from './shirt-golden.map.json';

const GARMENT = garmentKey('shirt-golden', 'M');
const MAP = realMap as unknown as GarmentPartMap;
/** The golden shirt's back yoke seam: one station repeats on the yoke side (38 pairs, 37 points). */
const BACK_YOKE = 'shirt-c2e329705c2cec4e9ddc';

type Result = Record<string, unknown> & typeof sample.result;

/** The real answer with its positions restored to the full count, cycling the kept points. */
function sleeveRemesh(patch: Record<string, unknown> = {}): Result {
  const kept = sample.result.positionsM;
  const positionsM = Array.from({ length: sample.positionCount }, (_, i) => kept[i % kept.length]);
  return structuredClone({ ...sample.result, positionsM, ...patch }) as unknown as Result;
}

function answer(
  result: unknown,
  context: Partial<LibraryEditContext> = {},
): ReturnType<typeof fitStatusFromLibrary> {
  return fitStatusFromLibrary({ garment: GARMENT, revision: 1, ...context }, { result });
}

function refused(error: unknown, revision = 1) {
  return fitStatusFromLibrary({ garment: GARMENT, revision, map: MAP }, { error });
}

function link() {
  const transport = stubTransport(GARMENT);
  const shirt = goldenShirt();
  const editor = createGarmentEditLink({
    garment: GARMENT,
    transport,
    initial: shirt,
    clock: manualClock(),
  });
  const heard: FitStatus[] = [];
  editor.onStatus((status) => heard.push(status));
  const summary = (edit: GarmentEdit) => `${edit.phase} r${edit.revision} b${edit.base}`;
  const changed = (edit: GarmentEdit) =>
    edit.changes.map((change) =>
      change.kind === 'outline' || change.kind === 'fabric'
        ? `${change.kind}:${change.panel}`
        : change.kind,
    );
  return { transport, shirt, editor, heard, summary, changed };
}

describe('fitStatusFromLibrary: the real right sleeve remesh (+20 mm)', () => {
  it('reads as settled on the remesh path with the new mesh counts', () => {
    const { status, detail } = answer(sleeveRemesh(), { map: MAP });
    expect(detail).toBeUndefined();
    expect(isFitStatus(status)).toBe(true);
    expect(status).toMatchObject({
      type: 'fit-status',
      garment: GARMENT,
      revision: 1,
      state: 'settled',
      path: 'remesh',
      ms: 78903.102,
    });
    expect(status.reason).toBeUndefined();
    expect(fitScreenState(status)).toBe('settled');
    expect(fitMeshChange(status)).toEqual({
      vertexCount: 1875,
      panels: [{ panel: 'SL_R', vertices: 445, previousVertices: 151 }],
    });
    expect(status.check).toEqual({
      seamGapMaxMm: sample.result.check.seamGapMaxMm,
      edgeLengthErrorPct: sample.result.check.edgeLengthErrorPct,
      lastMotionMm: sample.result.check.lastMotionMm,
      easedSeams: sample.result.check.easedSeams,
      baseline: sample.result.check.baseline,
    });
    expect(status.check?.easedSeams).toHaveLength(6);
  });

  it('keeps positions and per-seam lengths on the fit side', () => {
    const { status } = answer(sleeveRemesh());
    expect(Object.keys(status).sort()).toEqual(
      ['check', 'garment', 'mesh', 'ms', 'path', 'revision', 'state', 'type'].sort(),
    );
    expect(JSON.stringify(status).length).toBeLessThan(2000);
  });

  it('carries the triangle count once the library reports it', () => {
    const { status } = answer(sleeveRemesh({ triangleCount: 3412 }));
    expect(status.mesh?.triangleCount).toBe(3412);
    expect(() => answer(sleeveRemesh({ triangleCount: 0 }))).toThrow(/triangleCount/);
  });

  // Engine 2af66e172: every result carries triangleCount; a live remesh also publishes mesh.
  const published = (patch: Record<string, unknown> = {}) => ({
    vertexCount: sample.positionCount,
    triangleCount: 3412,
    panels: [
      {
        panel: sample.result.panel,
        vertices: sample.result.newVertexCount,
        previousVertices: sample.result.previousVertexCount,
      },
    ],
    ...patch,
  });

  it('reads the mesh the library publishes with a live remesh', () => {
    for (const state of [{ state: 'settled' }, { state: 'settling', reason: 'step-limit' }]) {
      const { status } = answer(
        sleeveRemesh({ ...state, triangleCount: 3412, mesh: published() }),
        { map: MAP },
      );
      expect(status.mesh).toEqual(published());
    }
  });

  it('a failed remesh publishes no mesh and keeps none; a mesh on it is refused', () => {
    const { status } = answer(
      sleeveRemesh({ state: 'failed', reason: 'non-finite', triangleCount: 3300 }),
    );
    expect(status.state).toBe('failed');
    expect(status.mesh).toBeUndefined();
    expect(() =>
      answer(sleeveRemesh({ state: 'failed', reason: 'non-finite', mesh: published() })),
    ).toThrow(/rule 26/);
    expect(() =>
      answer(sleeveRemesh({ path: 'same-mesh', triangleCount: 3412, mesh: published() })),
    ).toThrow(/rule 26/);
  });

  it('a same-mesh result with its triangle count brings no mesh change', () => {
    const { status } = answer(sleeveRemesh({ path: 'same-mesh', triangleCount: 3412 }));
    expect(status.mesh).toBeUndefined();
  });

  it('refuses a published mesh that disagrees with the result', () => {
    const run = (mesh: unknown, triangleCount = 3412) =>
      answer(sleeveRemesh({ triangleCount, mesh }));
    expect(() => run(published({ vertexCount: 10 }))).toThrow(/vertices, the positions/);
    expect(() => run(published({ triangleCount: 3000 }))).toThrow(/3000 triangles/);
    expect(() => run(published({ panels: [] }))).toThrow(/panels it rebuilt/);
    expect(() => run(published({ panels: [{ ...published().panels[0], vertices: 1 }] }))).toThrow(
      /does not match the remesh/,
    );
    expect(() => run(published({ panels: [{ panel: 'BP', vertices: 1 }] }))).toThrow(
      /new and old vertex counts/,
    );
    expect(() => run('mesh')).toThrow(/must be an object/);
  });

  it('keeps the mesh change at the step limit: the new mesh is live (rule 6)', () => {
    const { status } = answer(sleeveRemesh({ state: 'settling', reason: 'step-limit' }));
    expect(status).toMatchObject({ state: 'settling', reason: 'step-limit', path: 'remesh' });
    expect(fitMeshChange(status)?.vertexCount).toBe(1875);
    expect(fitScreenState(status)).toBe('settling');
  });

  it('a failed remesh keeps the old mesh: no mesh, no check, positions unread (rule 6)', () => {
    // A failed state may hold NaN, which JSON carries as null.
    const positionsM = [[null, 0, 0]];
    const { status } = answer(sleeveRemesh({ state: 'failed', reason: 'non-finite', positionsM }));
    expect(status).toEqual({
      type: 'fit-status',
      garment: GARMENT,
      revision: 1,
      state: 'failed',
      path: 'remesh',
      ms: 78903.102,
      reason: 'non-finite',
    });
    expect(fitMeshChange(status)).toBeNull();
    expect(fitScreenState(status)).toBe('needs-rebuild');
  });

  it('a same-mesh edit brings no mesh change', () => {
    const { status } = answer(sleeveRemesh({ path: 'same-mesh' }));
    expect(status).toMatchObject({ state: 'settled', path: 'same-mesh' });
    expect(fitMeshChange(status)).toBeNull();
  });

  it('refuses a malformed result instead of guessing', () => {
    expect(() => answer(sleeveRemesh({ revision: 2 }))).toThrow(/revision 2, the edit was 1/);
    expect(() => answer(sleeveRemesh({ path: 'rebuild' }))).toThrow(/path rebuild/);
    expect(() => answer(sleeveRemesh({ state: 'queued' }))).toThrow(/state queued/);
    expect(() => answer(sleeveRemesh({ check: undefined }))).toThrow(/check is missing/);
    expect(() => answer(sleeveRemesh({ reason: 'step-limit' }))).toThrow(/reason/);
    expect(() => answer(sleeveRemesh({ newVertexCount: 2000 }))).toThrow(/more vertices/);
    const positionsM = sleeveRemesh().positionsM.map((point, i) =>
      i === 7 ? [0, null, 0] : point,
    );
    expect(() => answer(sleeveRemesh({ positionsM }))).toThrow(/three finite numbers/);
    expect(() => answer('not a result')).toThrow(/not an object/);
  });
});

describe('isFitStatus: the mesh change', () => {
  const mesh = {
    vertexCount: 1875,
    panels: [{ panel: 'SL_R', vertices: 445, previousVertices: 151 }],
  };
  const base = { type: 'fit-status', garment: GARMENT, revision: 1, path: 'remesh', mesh };

  it('comes only with an accepted remesh', () => {
    expect(isFitStatus({ ...base, state: 'settled' })).toBe(true);
    expect(isFitStatus({ ...base, state: 'settling', reason: 'step-limit' })).toBe(true);
    expect(isFitStatus({ ...base, state: 'settling' })).toBe(false);
    expect(isFitStatus({ ...base, state: 'failed', reason: 'diverged' })).toBe(false);
    expect(isFitStatus({ ...base, state: 'needs-rebuild' })).toBe(false);
    expect(isFitStatus({ ...base, state: 'settled', path: 'same-mesh' })).toBe(false);
  });

  it('needs whole positive counts, each panel once, none above the garment', () => {
    const withMesh = (value: unknown) => isFitStatus({ ...base, state: 'settled', mesh: value });
    expect(withMesh({ ...mesh, triangleCount: 3412 })).toBe(true);
    expect(withMesh({ ...mesh, vertexCount: 0 })).toBe(false);
    expect(withMesh({ ...mesh, triangleCount: 1.5 })).toBe(false);
    expect(withMesh({ ...mesh, panels: [] })).toBe(false);
    expect(withMesh({ ...mesh, panels: [mesh.panels[0], mesh.panels[0]] })).toBe(false);
    expect(withMesh({ ...mesh, panels: [{ ...mesh.panels[0], vertices: 2000 }] })).toBe(false);
  });
});

describe('the part map after a remesh', () => {
  it('stays right: the same panel and seam keys, the same stations on both sides', () => {
    expect(partMapProblem(MAP)).toBeNull();
    expect(remeshMapProblem(MAP, sleeveRemesh())).toBeNull();
    const seams = new Set(MAP.seams.map(({ key }) => key));
    const touched = sample.result.seamCounts;
    expect(touched).toHaveLength(4);
    for (const { id, counts } of touched) {
      expect(seams.has(id)).toBe(true);
      expect(counts[0]).toBe(counts[1]);
    }
  });

  it('a remesh that lost a station or names an unknown key asks for a rebuild and a new map', () => {
    const [first, ...rest] = sample.result.seamCounts;
    const lost = sleeveRemesh({ seamCounts: [{ ...first, counts: [17, 16] }, ...rest] });
    const withMap = answer(lost, { map: MAP });
    expect(withMap.status).toEqual({
      type: 'fit-status',
      garment: GARMENT,
      revision: 1,
      state: 'needs-rebuild',
    });
    expect(withMap.detail).toMatch(/stations differ/);
    // Without a map the station check still holds.
    expect(answer(lost).status.state).toBe('needs-rebuild');

    const unknownSeam = sleeveRemesh({ seamCounts: [{ ...first, id: 'shirt-unknown' }, ...rest] });
    expect(answer(unknownSeam, { map: MAP }).detail).toMatch(/seam shirt-unknown is not in/);
    const unknownPanel = sleeveRemesh({ panel: 'SL_X' });
    expect(answer(unknownPanel, { map: MAP }).detail).toMatch(/panel SL_X is not in/);
  });

  it("keeps the editor's seam fingerprints: the next edit is a plain diff, not a rebuild", () => {
    const { transport, shirt, editor, heard, summary, changed } = link();
    const released = movePoint(shirt, 'SL_R', 10, 0.02, 0);
    editor.commit(released);
    transport.emit(answer(sleeveRemesh(), { map: MAP }).status);
    expect(heard.map((status) => `${status.state} r${status.revision}`)).toEqual(['settled r1']);
    expect(fitMeshChange(heard[0])?.panels[0].vertices).toBe(445);

    editor.commit(movePoint(released, 'FP_R', 5, 0.01, 0));
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b1']);
    expect(changed(transport.sent[1])).toEqual(['outline:FP_R']);
  });

  it('a new mesh reaches the picture even when a newer revision answered first', () => {
    const { transport, shirt, editor, heard } = link();
    const released = movePoint(shirt, 'SL_R', 10, 0.02, 0);
    editor.commit(released);
    editor.commit(movePoint(released, 'FP_R', 5, 0.01, 0));
    transport.answer({ revision: 2, state: 'queued' });
    transport.emit(answer(sleeveRemesh(), { map: MAP }).status);
    expect(heard.map((status) => `${status.state} r${status.revision}`)).toEqual([
      'queued r2',
      'settled r1',
    ]);
    expect(fitMeshChange(heard[1])?.vertexCount).toBe(1875);
    expect(editor.status()?.revision).toBe(2);
  });
});

describe('refusals of the fast path come back as needs-rebuild (rule 25)', () => {
  it('the back yoke seam of the golden shirt joins the yoke and the back', () => {
    const seam = realMap.seams.find(({ key }) => key === BACK_YOKE);
    expect(seam?.label).toBe('Back yoke');
    expect(seam?.sides.map(({ piece }) => piece)).toEqual(['BP', 'BP_1']);
  });

  const refusals: { name: string; panel: string; error: unknown }[] = [
    {
      name: 'an inverted triangle after an outline edit',
      panel: 'SL_R',
      error: 'needs-rebuild: an edited rest triangle is inverted or collapsed in SL_R',
    },
    {
      name: 'a repeated station on the back yoke seam, remeshing the yoke',
      panel: 'BP',
      error: `needs-rebuild: Mismatched stitch stations on ${BACK_YOKE}`,
    },
    {
      name: 'a repeated station on the back yoke seam, remeshing the back',
      panel: 'BP_1',
      error: new Error(`needs-rebuild: Mismatched stitch stations on ${BACK_YOKE}`),
    },
    {
      name: 'a scene with folds',
      panel: 'CLR_3',
      error: 'needs-rebuild: this scene uses finishing folds, presses or contact distances',
    },
  ];

  it.each(refusals)('$name', ({ panel, error }) => {
    const { transport, shirt, editor, heard, changed } = link();
    const released = movePoint(shirt, panel, 2, 0.01, 0);
    editor.commit(released);
    expect(changed(transport.sent[0])).toEqual([`outline:${panel}`]);

    const { status, detail } = refused(error);
    expect(status).toEqual({
      type: 'fit-status',
      garment: GARMENT,
      revision: 1,
      state: 'needs-rebuild',
    });
    expect(detail).toBe(error instanceof Error ? error.message : error);
    transport.emit(status);
    expect(heard).toEqual([status]);
    expect(fitMeshChange(heard[0])).toBeNull();
    expect(fitScreenState(editor.status() ?? { state: 'settled' })).toBe('needs-rebuild');
  });

  it('a needs-sync refusal reads as needs-sync, and the editor sends the whole garment', () => {
    const { transport, shirt, editor, heard, summary } = link();
    editor.commit(movePoint(shirt, 'SL_R', 10, 0.01, 0));
    const { status, detail } = refused('needs-sync: edit 1 targets revision 0, live revision is 3');
    expect(status.state).toBe('needs-sync');
    expect(detail).toMatch(/live revision is 3/);
    transport.emit(status);
    expect(heard.map((item) => item.state)).toEqual(['needs-sync']);
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b2']);
    expect(isFullResend(transport.sent[1])).toBe(true);
  });

  it('any other library error is a failed edit: the old state stays, the next edit goes whole', () => {
    const { transport, shirt, editor, summary } = link();
    const released = movePoint(shirt, 'SL_R', 10, 0.01, 0);
    editor.commit(released);
    const error = 'Remeshing moved a vertex of another panel before settling';
    const { status, detail } = refused(error);
    expect(status).toEqual({ type: 'fit-status', garment: GARMENT, revision: 1, state: 'failed' });
    expect(detail).toBe(error);
    transport.emit(status);
    editor.commit(movePoint(released, 'FP_R', 5, 0.01, 0));
    expect(transport.sent.map(summary)).toEqual(['commit r1 b0', 'commit r2 b2']);
  });

  it('checks its own input', () => {
    const error: LibraryEditAnswer = { error: 'needs-rebuild: x' };
    expect(() => fitStatusFromLibrary({ garment: '', revision: 1 }, error)).toThrow(/garment/);
    expect(() => fitStatusFromLibrary({ garment: GARMENT, revision: -1 }, error)).toThrow(
      /revision/,
    );
  });
});
