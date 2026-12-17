import { describe, expect, it } from 'vitest';
import { goldenShirt, manualClock, movePoint, stubTransport } from './garment-edit.test-fixture';
import { fitStatusFromLibrary } from './library';
import {
  coldLiveFit,
  followOutline,
  libraryEditInput,
  liveFitAfter,
  type LibraryEditInput,
  type LiveFit,
  type SolverScene,
} from './library-input';
import { createGarmentEditLink } from './link';
import type { GarmentPartMap } from './part-map';
import {
  ALL_PANELS,
  garmentKey,
  type Change,
  type FitStatus,
  type FlatPoint,
  type GarmentEdit,
} from './protocol';
import realMap from './shirt-golden.map.json';
import sleeve from './shirt-golden.sl-r.mesh.json';

const GARMENT = garmentKey('shirt-golden', 'M');
const MAP = realMap as unknown as GarmentPartMap;
const SEAM = MAP.seams[0].key;
/** The lowest point of the golden right sleeve's outline: the middle of its hem. */
const HEM = 82;

type Flat = readonly [number, number];

/** A scene with the golden right sleeve's real mesh; the left sleeve is a copy that must not move. */
function liveFit(): LiveFit {
  const world = [0, 0, 0] as const;
  const mesh = sleeve.flat.map(([x, y]) => ({ flat: [x, y] as const, world }));
  const scene: SolverScene = {
    version: 1,
    vertices: [...mesh, ...mesh.map((vertex) => ({ ...vertex }))],
    triangles: sleeve.triangles,
    panels: [
      { id: 'SL_R', vertexStart: 0, vertexCount: mesh.length, material: 'visual-light-woven' },
      { id: 'SL_L', vertexStart: mesh.length, vertexCount: mesh.length },
    ],
    seams: MAP.seams.map(({ key }) => ({ id: key, operation: 1, pairs: [], stiffnessNPerM2: 1e6 })),
    options: {
      drapeFabric: 'cotton',
      panelFabrics: { SL_R: { preset: 'cotton', grainDegrees: 90 } },
    },
    body: { kept: true },
  };
  return coldLiveFit(scene, goldenShirt(), MAP);
}

function edit(changes: Change[], revision = 1, base = 0): GarmentEdit {
  return { type: 'garment-edit', garment: GARMENT, revision, base, phase: 'commit', changes };
}

function outlineOf(live: LiveFit, panel: string): FlatPoint[] {
  const found = live.snapshot.panels.find(({ id }) => id === panel);
  if (!found) throw new Error(panel);
  return found.outline.map(([x, y]) => [x, y]);
}

function moved(outline: FlatPoint[], index: number, dx: number, dy: number): FlatPoint[] {
  return outline.map(([x, y], at) => (at === index ? [x + dx, y + dy] : [x, y]));
}

function input(result: ReturnType<typeof libraryEditInput>): LibraryEditInput {
  if (!result.ok) throw new Error(result.problem);
  return result.input;
}

const flats = (scene: SolverScene, start: number, count: number) =>
  scene.vertices.slice(start, start + count).map(({ flat }) => flat);

function signedAreas(points: readonly Flat[]): number[] {
  return sleeve.triangles.map(([a, b, c]) => {
    const [ax, ay] = points[a];
    const [bx, by] = points[b];
    const [cx, cy] = points[c];
    return (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
  });
}

const distance = (a: Flat, b: Flat) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const COUNT = sleeve.flat.length;

describe('followOutline', () => {
  const square: Flat[] = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];

  it('leaves every point where it is when the outline did not move', () => {
    for (const point of [[0.3, 0.7] as Flat, [0.5, 0] as Flat, [1.0001, 0.5] as Flat])
      expect(followOutline(point, square, square)).toEqual(point);
  });

  it('carries an affine change of the outline exactly, inside and on the edges', () => {
    const map = ([x, y]: Flat): Flat => [2 * x + 0.5 * y + 3, -x + y - 1];
    const to = square.map(map);
    for (const point of [
      [0.3, 0.7],
      [0.5, 0],
      [1, 0.25],
      [0, 0],
      [0.999, 0.001],
    ] as Flat[]) {
      const [x, y] = followOutline(point, square, to);
      expect(x).toBeCloseTo(map(point)[0], 12);
      expect(y).toBeCloseTo(map(point)[1], 12);
    }
  });

  it('moves an edge point along its edge only with the two ends of that edge', () => {
    const to = square.map(([x, y], index): Flat => (index === 2 ? [x + 0.1, y] : [x, y]));
    expect(followOutline([0.5, 0], square, to)).toEqual([0.5, 0]);
    const [x, y] = followOutline([1, 0.5], square, to);
    expect(x).toBeCloseTo(1.05, 12);
    expect(y).toBeCloseTo(0.5, 12);
  });
});

describe('libraryEditInput: a point moved on the golden sleeve', () => {
  it('moves the sleeve mesh after its hem and nothing else', () => {
    const live = liveFit();
    const before = structuredClone(live.scene);
    const hem = moved(outlineOf(live, 'SL_R'), HEM, 0, -0.02);
    const result = libraryEditInput(live, edit([{ kind: 'outline', panel: 'SL_R', outline: hem }]));
    const sent = input(result);

    expect(sent.base).toBe(0);
    expect(sent.revision).toBe(1);
    expect(sent.changedPanels).toEqual(['SL_R']);
    expect(sent.scene.vertices).toHaveLength(2 * COUNT);
    expect(sent.scene.triangles).toBe(live.scene.triangles);
    expect(sent.scene.body).toBe(live.scene.body);
    expect(live.scene).toEqual(before);

    const old = flats(live.scene, 0, COUNT);
    const now = flats(sent.scene, 0, COUNT);
    const target = outlineOf(live, 'SL_R')[HEM];
    const nearest = old.reduce(
      (best, point, index) =>
        distance(point, target) < distance(old[best], target) ? index : best,
      0,
    );
    expect(now[nearest][0]).toBeCloseTo(old[nearest][0], 5);
    expect(now[nearest][1] - old[nearest][1]).toBeCloseTo(-0.02, 5);

    const far = old
      .map((point, index) => ({ point, index }))
      .filter(({ point }) => distance(point, target) > 0.15);
    expect(far.length).toBeGreaterThan(20);
    for (const { index } of far) expect(distance(now[index], old[index])).toBeLessThan(0.0005);

    const areas = signedAreas(old);
    signedAreas(now).forEach((area, index) =>
      expect(Math.sign(area)).toBe(Math.sign(areas[index])),
    );
    for (let index = COUNT; index < 2 * COUNT; index++)
      expect(sent.scene.vertices[index]).toBe(live.scene.vertices[index]);
  });

  it('follows a sparse editor outline too, without flipping a triangle', () => {
    const live = liveFit();
    const sparse = outlineOf(live, 'SL_R').filter((_, index) => index % 3 === 0);
    const sparseLive = coldLiveFit(
      live.scene,
      {
        ...live.snapshot,
        panels: live.snapshot.panels.map((panel) =>
          panel.id === 'SL_R' ? { ...panel, outline: sparse } : panel,
        ),
      },
      MAP,
    );
    const outline = moved(sparse, 27, 0.015, -0.015);
    const sent = input(
      libraryEditInput(sparseLive, edit([{ kind: 'outline', panel: 'SL_R', outline }])),
    );
    const old = flats(live.scene, 0, COUNT);
    const now = flats(sent.scene, 0, COUNT);
    const areas = signedAreas(old);
    signedAreas(now).forEach((area, index) =>
      expect(Math.sign(area)).toBe(Math.sign(areas[index])),
    );
    const shift = Math.max(...now.map((point, index) => distance(point, old[index])));
    expect(shift).toBeGreaterThan(0.015);
    expect(shift).toBeLessThan(0.0213);
  });

  it('lands a drag of many steps where one step lands, and puts the mesh back exactly', () => {
    const live = liveFit();
    const original = outlineOf(live, 'SL_R');
    const step = (fit: LiveFit, outline: FlatPoint[], revision: number) => {
      const out = libraryEditInput(
        fit,
        edit([{ kind: 'outline', panel: 'SL_R', outline }], revision, revision - 1),
      );
      if (!out.ok) throw new Error(out.problem);
      return out;
    };
    let fit = live;
    for (let i = 1; i <= 10; i++)
      fit = step(fit, moved(original, HEM, 0.001 * i, -0.003 * i), i).next;
    const once = step(live, moved(original, HEM, 0.01, -0.03), 1).next;
    expect(flats(fit.scene, 0, COUNT)).toEqual(flats(once.scene, 0, COUNT));

    const back = step(fit, original, 11).next;
    back.scene.vertices.forEach((vertex, index) => expect(vertex).toBe(live.scene.vertices[index]));
  });
});

describe('libraryEditInput: the other changes', () => {
  it('names every panel of the map on a full resend and moves none that did not change', () => {
    const live = liveFit();
    const changes: Change[] = live.snapshot.panels.map((panel) => ({
      kind: 'outline',
      panel: panel.id,
      outline: panel.outline.map(([x, y]) => [x, y]),
    }));
    const sent = input(libraryEditInput(live, edit(changes, 4, 4)));
    expect(sent.changedPanels).toEqual(MAP.panels.map(({ panel }) => panel));
    sent.scene.vertices.forEach((vertex, index) => expect(vertex).toBe(live.scene.vertices[index]));
  });

  it('writes a fabric into the scene options, keeping the grain', () => {
    const live = liveFit();
    const one = input(
      libraryEditInput(live, edit([{ kind: 'fabric', panel: 'SL_R', fabric: 'denim' }])),
    );
    expect(one.changedPanels).toEqual(['SL_R']);
    expect(one.scene.options?.panelFabrics).toEqual({
      SL_R: { preset: 'denim', grainDegrees: 90 },
    });
    expect(one.scene.options?.drapeFabric).toBe('cotton');

    const all = input(
      libraryEditInput(live, edit([{ kind: 'fabric', panel: ALL_PANELS, fabric: 'silk' }])),
    );
    expect(all.changedPanels).toEqual(MAP.panels.map(({ panel }) => panel));
    expect(all.scene.options?.panelFabrics?.BP).toEqual({ preset: 'silk', grainDegrees: 0 });
    expect(live.scene.options?.panelFabrics).toEqual({
      SL_R: { preset: 'cotton', grainDegrees: 90 },
    });
  });

  it('takes seam stiffness from the editor and names no panel for a seam alone', () => {
    const live = liveFit();
    const sent = input(
      libraryEditInput(live, edit([{ kind: 'seam-params', seam: SEAM }]), {
        seamStiffnessNPerM2: { [SEAM]: 2e6 },
      }),
    );
    expect(sent.changedPanels).toEqual([]);
    expect(sent.scene.seams.find(({ id }) => id === SEAM)?.stiffnessNPerM2).toBe(2e6);
    expect(sent.scene.seams[1]).toBe(live.scene.seams[1]);
    expect(sent.scene.vertices).toEqual(live.scene.vertices);
  });

  it.each<[string, Change[]]>([
    ['structure change: seam', [{ kind: 'structure', reason: 'seam' }]],
    ['panel XX is not in the part map', [{ kind: 'outline', panel: 'XX', outline: [] }]],
    ['seam nope is not in the scene', [{ kind: 'seam-params', seam: 'nope' }]],
    [
      'panel SL_R: outline has 98 points, the cold one 99',
      [{ kind: 'outline', panel: 'SL_R', outline: outlineOf(liveFit(), 'SL_R').slice(1) }],
    ],
    [
      'panel BP is not in the scene',
      [{ kind: 'outline', panel: 'BP', outline: moved(outlineOf(liveFit(), 'BP'), 0, 0.01, 0) }],
    ],
  ])('asks for a rebuild: %s', (problem, changes) => {
    expect(libraryEditInput(liveFit(), edit(changes))).toEqual({
      ok: false,
      outcome: 'needs-rebuild',
      problem,
    });
  });
});

describe('liveFitAfter', () => {
  const status = (patch: Partial<FitStatus>): FitStatus => ({
    type: 'fit-status',
    garment: GARMENT,
    revision: 1,
    state: 'settled',
    ...patch,
  });

  it('makes the edited scene live only when the library kept it', () => {
    const live = liveFit();
    const outline = moved(outlineOf(live, 'SL_R'), HEM, 0, -0.01);
    const pkg = libraryEditInput(live, edit([{ kind: 'outline', panel: 'SL_R', outline }]));
    if (!pkg.ok) throw new Error(pkg.problem);
    expect(liveFitAfter(live, pkg, status({}))).toBe(pkg.next);
    expect(liveFitAfter(live, pkg, status({ state: 'settling', reason: 'step-limit' }))).toBe(
      pkg.next,
    );
    expect(liveFitAfter(live, pkg, status({ state: 'failed', reason: 'diverged' }))).toBe(live);
    expect(liveFitAfter(live, pkg, status({ state: 'needs-sync' }))).toBe(live);
    expect(liveFitAfter(live, pkg, status({ revision: 2 }))).toBe(live);
    expect(() => liveFitAfter(live, pkg, status({ mesh: { vertexCount: 1, panels: [] } }))).toThrow(
      /rebuild/,
    );
  });
});

describe('example: editor → link → library input → status', () => {
  it('a hem drag reaches the library as one input and comes back as settled', () => {
    const clock = manualClock();
    const transport = stubTransport(GARMENT);
    const shirt = goldenShirt();
    const link = createGarmentEditLink({ garment: GARMENT, transport, initial: shirt, clock });
    let live = liveFit();

    // The fit side: each message the link sends becomes one library call.
    const library = (json: string) => {
      const sent = JSON.parse(json) as LibraryEditInput;
      return {
        result: {
          revision: sent.revision,
          path: 'same-mesh',
          state: 'settled',
          ms: 40,
          check: {
            seamGapMaxMm: 0.4,
            edgeLengthErrorPct: 0.2,
            lastMotionMm: 0.01,
            easedSeams: [],
            baseline: { seamGapMaxMm: 0.4, edgeLengthErrorPct: 0.2 },
          },
          lengths: [],
          positionsM: sent.scene.vertices.map(() => [0, 1, 0]),
        },
      };
    };

    link.commit(movePoint(shirt, 'SL_R', HEM, 0, -0.02));
    const [message] = transport.sent;
    const pkg = libraryEditInput(live, message);
    if (!pkg.ok) throw new Error(pkg.problem);
    const answer = library(JSON.stringify(pkg.input));
    const { status } = fitStatusFromLibrary(
      { garment: GARMENT, revision: message.revision },
      answer,
    );
    live = liveFitAfter(live, pkg, status);

    expect(pkg.input.changedPanels).toEqual(['SL_R']);
    expect(status.state).toBe('settled');
    expect(live).toBe(pkg.next);
    link.dispose();
  });
});
