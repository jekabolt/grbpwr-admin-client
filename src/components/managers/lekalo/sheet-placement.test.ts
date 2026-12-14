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
  expect(upper![1] - 0.03).toBeCloseTo(Math.max(front![1] + 0.04, back![1] + 0.025));
  expect(upper![2] - lower![2]).toBeCloseTo(2 * SELF_GAP);
  expect(front![2]).toBeLessThan(lower![2]);
  expect(placeSheetPanels(band(false)).pieces[0]!.positionM[1]).toBeLessThan(lower![1]);
  vi.stubGlobal('localStorage', { getItem: () => '["bottom"]' });
  expect(placeSheetPanels(f).pieces[0]!.positionM[1]).toBe(0);
});
