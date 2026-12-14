import { afterEach, expect, it, vi } from 'vitest';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { SELF_GAP } from './gpu-fit/gpu-fit-shared';
import type { ShirtFixture } from './fixture';
import { placeSheetPanels } from './sheet-placement';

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
