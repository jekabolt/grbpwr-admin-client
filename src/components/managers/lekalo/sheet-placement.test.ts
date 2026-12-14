import { afterEach, expect, it, vi } from 'vitest';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import type { ShirtFixture } from './fixture';
import {
  placeSheetPanels,
  pocketApproaches,
  registerPocketCorners,
  separateBackUnits,
  staggerPocketPlanes,
} from './sheet-placement';

function sample() {
  const pieces = ['a', 'b'].map((pieceId) => ({
    pieceId,
    positionM: [0, 0, 0],
    rotationRad: [0, 0, 0],
    sourceCenterMm: { x: 50, y: 50 },
    cameraMm: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
  }));
  const side = (pieceId: string, x: number) => ({
    pieceId,
    lengthMm: 100,
    samples: [
      { x, y: 0 },
      { x, y: 100 },
    ],
  });
  const seams = [{ id: 'later', sideA: side('a', 100), sideB: side('b', 0), direction: 'same' }];
  const card = {
    seams: [{ seam_key: 'later', review: true, status: 'confirmed' }],
    operations: [],
    mounts: [{ lineKey: 'a', x: 0, height: 1, angle: 0, back: false, depth: 0.3 }],
  };
  return {
    pieces,
    seams,
    sha256: 'example',
    projection: { pieces, sizeToken: 'small' },
    tableProjection: { pieces },
    sheetLayers: { card, lineByPiece: new Map(pieces.map((p) => [p.pieceId, p.pieceId])) },
  } as unknown as ShirtFixture;
}

afterEach(() => vi.unstubAllGlobals());

it('registers both walls on the new corner together without moving a manual arrangement', () => {
  const pieceIds = ['a', 'b', 'c', 'd'];
  const side = (pieceId: string, dy: number) => ({
    pieceId,
    fitSewingSamples: [
      { x: 0, y: 0 },
      { x: 10, y: dy },
    ],
  });
  const f = {
    pieces: pieceIds.map((pieceId) => ({ pieceId, sourceCenterMm: { x: 0, y: 0 } })),
    seams: [
      { id: 'host', sideA: side('a', 100), sideB: side('b', 100) },
      { id: 'pair', sideA: side('c', -80), sideB: side('d', -80) },
    ],
    sheetLayers: { card: { seams: [{ seam_key: 'host', afterPocket: 'pair' }] } },
  } as unknown as ShirtFixture;
  const setup = (x: number, inner = x, direct = new Set<string>(), fixture = f) => {
    const poses = new Map(
      pieceIds.map((id) => [
        id,
        {
          x: id === 'c' ? x : id === 'd' ? inner : 0,
          y: 0,
          angle: Math.PI / 2,
          back: false,
        },
      ]),
    );
    registerPocketCorners(fixture, poses, [['a', 'c', 'd']], direct);
    return [...poses.values()].map((q) => q.x);
  };
  const dx = SELF_GAP;
  expect(setup(dx)).toEqual([0, 0, 0, 0]);
  expect(setup(dx, dx * 1.5)).toEqual([0, 0, dx, dx * 1.5]);
  expect(setup(dx * 3)).toEqual([0, 0, dx * 3, dx * 3]);
  expect(setup(dx, dx, new Set(['d']))).toEqual([0, 0, dx, dx]);
  expect(setup(dx, dx, undefined, { ...f, seams: f.seams.slice(1) })).toEqual([0, 0, dx, dx]);
  expect(setup(dx, dx, undefined, { ...f, layerByPiece: new Map([['b', 1]]) })).toEqual([
    0,
    0,
    dx,
    dx,
  ]);
});

it('projects a side approach through only its own stack in either orientation', () => {
  for (const sign of [-1, 1]) {
    const units = new Map([['h', ['h', 'w', 'i', 'p', 'q']]]);
    const sides = [['f', 'n', 's']] as const;
    const planes = new Map(
      ['i', 'w', 'h', 'p', 'q', 's'].map((id, i) => [
        id,
        {
          pose: { x: 0.21 * sign, y: 1, angle: 0, back: id !== 's' },
          index: id === 's' ? 0 : i,
        },
      ]),
    );
    const links = ['h', 'q'].map((id) => ({
      id,
      peer: 's',
      weight: 1,
      offset: { x: -0.1 * sign, y: 0 },
      other: { x: 0.04 * sign, y: -0.02 },
    }));
    const apply = (rows = links) =>
      pocketApproaches(units, sides, rows, planes, 0.4 - 4 * SELF_GAP);
    const before = structuredClone(planes);
    const r = apply(),
      shift = r.get('i')!;
    expect(r.size).toBe(2);
    expect(shift.x * sign).toBeLessThan(0);
    expect(shift.y).toBeLessThan(0);
    expect(Math.hypot(shift.x, shift.y)).toBeCloseTo(
      SELF_GAP + (Math.hypot(0.06, 0.02) * 8 * SELF_GAP) / 0.4,
      12,
    );
    expect(r.get('w')).toEqual({ x: shift.x / 2, y: shift.y / 2 });
    expect(planes).toEqual(before);
    expect(apply([...links].reverse())).toEqual(r);
    expect(apply(links.slice(0, 1)).size).toBe(0);
    expect(apply([...links, links[0]!]).size).toBe(0);
    // At a shallow angle the approach still intersects the nearer wall.
    expect(pocketApproaches(units, sides, links, planes, 0.2).size).toBe(0);
    planes.get('s')!.pose.x = 0.4 * sign;
    expect(apply().size).toBe(0);
    planes.get('s')!.pose.x = 0.21 * sign;
    planes.get('i')!.index++;
    expect(apply().size).toBe(0);
  }
});

it('keeps both pocket walls at the same depths relative to each host in either order', () => {
  for (const reversed of [true, false]) {
    const units = new Map([
      ['a', ['a', 'c', 'e', 'i', 'g']],
      ['b', ['b', 'd', 'f', 'h', 'j']],
    ]);
    const planes = new Map(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((id, i) => [
        id,
        { index: [2, 3, 1, 1, 0, 0, 4, 4, 5, 5][i]! },
      ]),
    );
    staggerPocketPlanes(planes, reversed ? new Map([...units].reverse()) : units);
    expect([...planes.values()].map((q) => q.index)).toEqual([
      2, 2.5, 1, 1.5, 0, 0.5, 3, 3.5, 4, 4.5,
    ]);
    const once = structuredClone(planes);
    staggerPocketPlanes(planes, units);
    expect(planes).toEqual(once);
  }
});

it('leaves separately placed or missing inner walls alone', () => {
  const units = new Map([
    ['a', ['a', 'c', 'e']],
    ['b', ['b', 'd', 'f']],
  ]);
  const planes = new Map(
    ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => [id, { index: [2, 3, 1, 2, 0, 1][i]! }]),
  );
  const before = structuredClone(planes);
  staggerPocketPlanes(planes, units);
  expect(planes).toEqual(before);
  planes.set('d', { index: 1 });
  planes.set('f', { index: 0 });
  planes.delete('e');
  const missing = structuredClone(planes);
  staggerPocketPlanes(planes, units);
  expect(planes).toEqual(missing);
});

function fourCorners(offset = 0) {
  const tips = new Map([
    ['a', 160],
    ['b', -160],
    ['c', -120],
    ['d', 120],
  ]);
  const side = (pieceId: string, end: number, reverse = false, dx = 0) => {
    const fitSewingSamples = [
      { x: tips.get(pieceId)! + dx, y: 0 },
      { x: 0, y: end },
    ];
    if (reverse) fitSewingSamples.reverse();
    return { pieceId, fitSewingSamples };
  };
  const seams = [
    { sideA: side('a', 20), sideB: side('b', 20, true), direction: 'reversed' },
    { sideA: side('c', 10), sideB: side('d', 10) },
    { sideA: { ...side('a', -10, true, offset), walkBackward: true }, sideB: side('c', -10) },
    { sideA: side('b', -20), sideB: side('d', -20) },
  ];
  const poses = new Map(
    ['a', 'b', 'c', 'd', 'e', 'f'].map((id, i) => [
      id,
      {
        x: i % 2 ? -0.1 : 0.1,
        y: 1,
        angle: 0,
        back: id !== 'c' && id !== 'd',
      },
    ]),
  );
  const pieces = [...poses.keys()].map((pieceId) => ({ pieceId, sourceCenterMm: { x: 0, y: 0 } }));
  const units = new Map([
    ['a', ['a', 'e']],
    ['b', ['b', 'f']],
  ]);
  const direct = new Set(tips.keys());
  const fixture = { pieces, seams } as unknown as ShirtFixture;
  return { fixture, poses, direct, units, seams };
}

it('moves the registered back assemblies together before allocating overlapping planes', () => {
  for (const delta of [0, Number.EPSILON * 160]) {
    const { fixture, poses, direct, units } = fourCorners(delta);
    const before = structuredClone(poses);
    const fronts: NonNullable<Parameters<typeof separateBackUnits>[4]> = [];
    expect(separateBackUnits(fixture, poses, direct, units, fronts)).toBe(true);
    expect(fronts).toEqual([
      { pieceId: 'c', tip: { x: -120, y: 0 }, top: { x: 0, y: 10 }, foot: { x: 0, y: -10 } },
      { pieceId: 'd', tip: { x: 120, y: 0 }, top: { x: 0, y: 10 }, foot: { x: 0, y: -20 } },
    ]);
    for (const [id, pose] of poses) {
      const expected = before.get(id)!;
      if (expected.back) expected.x *= 1.2;
      expect(pose.x).toBeCloseTo(expected.x, 12);
      expect({ ...pose, x: expected.x }).toEqual(expected);
    }
  }
});

it('leaves an incomplete, ambiguous or manually arranged junction in its existing position', () => {
  for (const kind of [
    'offset',
    'missing',
    'duplicate',
    'layout',
    'layers',
    'unattached',
    'overlap',
    'flipped',
  ]) {
    const { fixture, poses, direct, units, seams } = fourCorners(kind === 'offset' ? 0.01 : 0);
    if (kind === 'missing') seams.pop();
    if (kind === 'duplicate') seams.push(seams[0]!);
    if (kind === 'layout') Object.assign(fixture, { panelLayout: {} });
    if (kind === 'layers') Object.assign(fixture, { layerByPiece: new Map([['a', 1]]) });
    if (kind === 'unattached') units.get('a')!.pop();
    if (kind === 'overlap') units.get('a')!.push('e');
    if (kind === 'flipped') seams[0] = { ...seams[0]!, direction: 'same' };
    const before = structuredClone(poses);
    expect(separateBackUnits(fixture, poses, direct, units)).toBe(false);
    expect(poses, kind).toEqual(before);
  }
});

it('keeps the deferred seam editable without using it to position fabric', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const f = sample();
  const actual = placeSheetPanels(f);
  expect(actual.seams).toBe(f.seams);
  expect(actual.pieces).toEqual(placeSheetPanels({ ...f, seams: [] }).pieces);
  expect(actual.pieces[1]!.positionM[1]).toBe(0);
});

it('uses an explicit decision to re-enable the join before assigning the initial positions', () => {
  const f = sample();
  vi.stubGlobal('localStorage', { getItem: () => '[]' });
  const active = placeSheetPanels(f);
  expect(active.pieces[1]!.positionM[1]).toBeCloseTo(0.95);
  expect(active.pieces[1]!.positionM[0]).toBeCloseTo(0.1);
  expect(f.pieces[1]!.positionM).toEqual([0, 0, 0]);
});

function pocket(reversed = false, opposite = true) {
  const f = sample();
  const ids = reversed ? ['b', 'a', 'c', 'd'] : ['a', 'b', 'c', 'd'];
  const pieces = ids.map((pieceId) => ({ ...f.pieces[0]!, pieceId }));
  const edge = (pieceId: string) => ({ ...f.seams[0]!.sideA, pieceId });
  const seam = (id: string, a: string, b: string) => ({
    ...f.seams[0]!,
    id,
    sideA: edge(a),
    sideB: edge(b),
  });
  const mount = (part: string, host: string) => ({
    part,
    host,
    angle: 0,
    flip: false,
    offset: { x: 0, y: 0 },
  });
  const front = { lineKey: 'c', x: 0, height: 1, angle: 0, back: false, depth: 0.3 };
  const card = {
    ...f.sheetLayers!.card!,
    seams: [],
    mounts: [front, { ...front, lineKey: 'd', back: opposite }],
  };
  return {
    ...f,
    pieces,
    seams: [seam('opening', 'a', 'c'), seam('curve', 'b', 'a'), seam('side', 'd', 'b')],
    projection: { ...f.projection, pieces },
    tableProjection: { ...f.tableProjection, pieces },
    patternSlots: new Map(
      ids.map((id) => [id, ['a', 'b'].includes(id) ? PURPOSE.pocketing : PURPOSE.main]),
    ),
    sheetLayers: {
      ...f.sheetLayers!,
      card,
      lineByPiece: new Map(ids.map((id) => [id, id])),
      pocketMounts: [mount('a', 'c'), mount('b', 'a')],
    },
  } satisfies ShirtFixture;
}

const depth = (f: ShirtFixture) =>
  Object.fromEntries(placeSheetPanels(f).pieces.map((p) => [p.pieceId, p.positionM[2]])) as Record<
    'a' | 'b' | 'c' | 'd',
    number
  >;

it('places the wall sewn to the opening outside its mate regardless of sheet order', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const first = depth(pocket());
  expect(first).toEqual(depth(pocket(true)));
  expect(first.b).toBeLessThan(first.a);
  expect(first.a).toBeLessThan(first.c);
  expect(first.d).toBeLessThan(0);
});

it('keeps the previous order for ambiguous, edited or deferred pocket joins', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const same = depth(pocket(false, false));
  expect(same.a).toBeLessThan(same.b);
  const f = pocket();
  const edited = depth({ ...f, layerByPiece: new Map([['b', 1]]) });
  expect(edited.a).toBeLessThan(edited.b);
  for (const { id } of f.seams) {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify([id]) });
    const deferred = depth(f);
    expect(deferred.a).toBeLessThan(deferred.b);
  }
});

function crowdedOpening(condition: 'clear' | 'blocked' | 'unknown') {
  const f = pocket(true);
  const added = ['u', 'v'];
  const ids = ['b', ...added, 'a', 'c', 'd'];
  const pieces = ids.map((pieceId) => {
    const low = pieceId === 'v' && condition === 'clear' ? 80 : 10;
    const vertices = [
      [10, low],
      [90, low],
      [90, low + 10],
      [10, low + 10],
    ].map(([x, y]) => ({ pointMm: { x, y } }));
    const contours =
      pieceId === 'v' && condition === 'unknown'
        ? []
        : [{ role: 'sewing-boundary', closed: true, vertices }];
    return { ...f.pieces[0]!, pieceId, pieceLineKey: pieceId, contours };
  });
  const mounts = f.sheetLayers.card.mounts;
  return {
    ...f,
    pieces,
    pieceFeatures: new Map(),
    projection: { ...f.projection, pieces },
    tableProjection: { ...f.tableProjection, pieces },
    patternSlots: new Map(ids.map((id) => [id, f.patternSlots.get(id) ?? PURPOSE.pocketing])),
    sheetLayers: {
      ...f.sheetLayers,
      lineByPiece: new Map(ids.map((id) => [id, id])),
      card: {
        ...f.sheetLayers.card,
        mounts: [...mounts, ...added.map((lineKey) => ({ ...mounts[0], lineKey }))],
      },
    },
  } as unknown as ShirtFixture;
}

it('balances the opening only across free space between the actual sewing outlines', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const f = crowdedOpening('clear');
  const clear = depth(f);
  expect(clear.a - clear.b).toBeCloseTo(clear.c - clear.a, 12);
  for (const other of [
    crowdedOpening('blocked'),
    crowdedOpening('unknown'),
    { ...f, layerByPiece: new Map([['c', 1]]) },
  ]) {
    const held = depth(other);
    expect(held.c).toBe(clear.c);
    expect(held.b).toBe(clear.b);
    expect(held.a - held.b).toBeGreaterThan(held.c - held.a);
  }
});

function band(opposite = true) {
  const f = pocket(false, opposite);
  const pieces = [f.pieces[0]!, f.pieces[2]!, f.pieces[3]!, f.pieces[1]!];
  const edge = (pieceId: string, y: number, x = 0, lengthMm = 100) => ({
    ...f.seams[0]!.sideA,
    pieceId,
    lengthMm,
    samples: [
      { x, y },
      { x: x + lengthMm, y },
    ],
  });
  const stack = { seamId: 'top', lower: 'a', upper: 'b', pressed: false };
  return {
    ...f,
    pieces,
    patternSlots: new Map(pieces.map((p) => [p.pieceId, PURPOSE.main])),
    sheetLayers: { ...f.sheetLayers, pocketMounts: [], stackedEdges: [stack] },
    seams: [
      { ...f.seams[0]!, id: 'top', sideA: edge('a', 100), sideB: edge('b', 100) },
      {
        ...f.seams[1]!,
        id: 'bottom',
        sideA: edge('b', 20),
        sideB: edge('c', 90, 0, 60),
        sideBTail: [edge('d', 75, 60, 40)],
      },
    ],
  } satisfies ShirtFixture;
}

it('keeps a doubled band above its joining paths and reserves adjacent planes', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const f = band();
  const actual = placeSheetPanels(f);
  const [lower, front, back, upper] = actual.pieces.map((p) => p.positionM);
  expect(lower!.slice(0, 2)).toEqual(upper!.slice(0, 2));
  expect(upper![1] - 0.03).toBeCloseTo(
    Math.max(front![1] + 0.04, back![1] + 0.025) + 2 * SELF_GAP,
    6,
  );
  expect(upper![2] - lower![2]).toBeCloseTo(2 * SELF_GAP);
  expect(front![2]).toBeLessThan(lower![2]);
  expect(placeSheetPanels(band(false)).pieces[0]!.positionM[1]).toBeLessThan(lower![1]);
  vi.stubGlobal('localStorage', { getItem: () => '["bottom"]' });
  expect(placeSheetPanels(f).pieces[0]!.positionM[1]).toBe(0);
});

function junction(twist = false) {
  const panel = (pieceId: string) => ({ ...sample().pieces[0]!, pieceId });
  const pieces = ['base', 'wall', 'bag', 'p', 'q'].map(panel);
  const pt = (x: number, y: number) => ({ x, y });
  const edge = (pieceId: string, x: number) => {
    const samples = [pt(x, 0), pt(x, 20)];
    return { pieceId, fitSewingSamples: samples, samples, lengthMm: 20 };
  };
  const seam = (id: string, a: string, b: string) => ({
    id,
    direction: 'same',
    sideA: edge(a, 50),
    sideB: edge(b, 10),
  });
  const raw = [seam('opening', 'base', 'wall'), seam('curve', 'wall', 'bag'), seam('s', 'p', 'q')];
  const guides = [
    {
      id: 'group-0',
      stations: 5,
      a: { pieceId: 'p', points: [pt(0, 0), pt(0.5, 0)] },
      b: { pieceId: 'bag', points: [pt(0, 0.1), pt(0.5, 0.1)] },
    },
    {
      id: 'group-1',
      stations: 5,
      a: { pieceId: 'q', points: [pt(0.1, 0), twist ? pt(0.1, 0.5) : pt(0.6, 0)] },
      b: { pieceId: 'bag', points: [pt(0.5, 0.1), pt(1, 0.1)] },
    },
  ];
  const card = {
    mounts: [{ lineKey: 'base', x: 0, height: 1, angle: 0, back: false, depth: 0.3 }],
    operations: [
      { operationNumber: 1, seamKeys: ['s'] },
      { operationNumber: 2, seamKeys: ['group'] },
    ],
    seams: [
      { seam_key: 's', status: 'confirmed', kind: 'edge' },
      { seam_key: 'group', status: 'confirmed', kind: 'surface', side_b: [{}, {}] },
    ],
  };
  const mount = (part: string, host: string) => ({
    part,
    host,
    angle: 0,
    flip: false,
    offset: pt(0, 0),
  });
  return {
    ...sample(),
    seams: raw,
    pieces,
    tableProjection: { pieces },
    layerGuides: guides,
    patternSlots: new Map(
      pieces.map(({ pieceId: id }) => [
        id,
        ['wall', 'bag'].includes(id) ? PURPOSE.pocketing : PURPOSE.main,
      ]),
    ),
    sheetLayers: {
      card,
      guides,
      lineByPiece: new Map(pieces.map((p) => [p.pieceId, p.pieceId])),
      pocketMounts: [mount('wall', 'base'), mount('bag', 'wall')],
    },
  } as unknown as ShirtFixture;
}

it('registers both sections at the shared stitch only while the pocket and earlier seam agree', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const f = junction();
  const [, , bag, p, q] = placeSheetPanels(f).pieces;
  expect(p!.positionM[0]).toBeCloseTo(bag!.positionM[0], 6);
  expect(q!.positionM[0]).toBeCloseTo(bag!.positionM[0] + 0.04, 6);
  expect(p!.positionM[1]).toBeCloseTo(bag!.positionM[1] + 0.01, 6);
  expect(q!.positionM[1]).toBeCloseTo(p!.positionM[1], 6);
  const twisted = junction(true);
  const manual = { ...twisted, layerByPiece: new Map([['q', 2]]) };
  expect(placeSheetPanels(twisted).pieces).toEqual(placeSheetPanels(manual).pieces);
  vi.stubGlobal('localStorage', { getItem: () => '["s"]' });
  expect(placeSheetPanels(f).pieces).toEqual(
    placeSheetPanels({ ...f, layerByPiece: manual.layerByPiece }).pieces,
  );
});

it('keeps the lower opening next to the correct wall only for a registered split opening', () => {
  vi.stubGlobal('localStorage', { getItem: () => null });
  const raw = junction();
  const edge = (pieceId: string, y: number) => ({
    contourId: pieceId,
    range: [0, 1] as const,
    vertexIds: ['start', 'end'],
    pieceId,
    lengthMm: 100,
    samples: [
      { x: 0, y },
      { x: 100, y },
    ],
  });
  const [opening, ...rest] = raw.seams;
  const f = {
    ...raw,
    seams: [{ ...opening!, sideA: edge('base', 90), sideB: edge('wall', 10) }, ...rest],
    sheetLayers: {
      ...raw.sheetLayers!,
      pocketMounts: raw.sheetLayers!.pocketMounts!.map((m) =>
        m.part === 'wall' ? { ...m, offset: { x: 0, y: 80 } } : m,
      ),
    },
  };
  const planes = (fixture: ShirtFixture) =>
    placeSheetPanels(fixture)
      .pieces.slice(0, 3)
      .map((p) => p.positionM[2]);
  const [base, wall, bag] = planes(f);
  expect(wall!).toBeLessThan(base!);
  expect(wall!).toBeGreaterThan(bag!);
  const reversed = {
    ...f,
    pieces: [f.pieces[0]!, f.pieces[2]!, f.pieces[1]!, ...f.pieces.slice(3)],
  };
  expect(planes(reversed)).toEqual([base, bag, wall]);
  const edited = { ...f, layerByPiece: new Map([['wall', 1]]) };
  const original = planes(edited);
  expect(original[1]!).toBeLessThan(original[2]!);
  const lift = (x: ShirtFixture) => placeSheetPanels(x).pieces.map((p) => p.positionM[1]);
  const before = lift(edited);
  for (const [i, y] of lift(f).entries())
    expect(y - before[i]!).toBeCloseTo(i < 2 ? 0 : SELF_GAP, 6);
  expect(planes({ ...f, layerGuides: [] })).toEqual(original);
  expect(
    planes({
      ...f,
      seams: [{ ...opening!, sideA: edge('base', 70), sideB: edge('wall', 10) }, ...rest],
    }),
  ).toEqual(original);
  expect(planes({ ...f, seams: [...f.seams, f.seams[1]!] })).toEqual(original);
  vi.stubGlobal('localStorage', { getItem: () => '["s"]' });
  expect(planes(f)).toEqual(original);
});
