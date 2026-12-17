import { expect, it } from 'vitest';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { pairSeamChain } from './seam-chain';
import { sheetStitches } from './sheet-plies';

function side(pieceId: string, lengthMm: number): ShirtSide {
  const samples = [
    { x: 0, y: 0 },
    { x: lengthMm, y: 0 },
  ];
  return {
    pieceId,
    contourId: pieceId,
    range: [0, 1],
    vertexIds: ['start', 'end'],
    lengthMm,
    samples,
    fitSewingSamples: samples,
  };
}
const a = side('a', 100),
  b = side('b', 100);
const edge = {
  id: 'pair',
  name: 'edge',
  operationNumber: 1,
  proportional: true,
  sideA: a,
  sideB: b,
  direction: 'reversed',
} as const;
const host = {
  ...edge,
  id: 'join',
  operationNumber: 2,
  sideA: side('u', 30),
  sideATail: [side('v', 70)],
  sideB: { ...a },
  sideBTail: [{ ...b }],
} as const;

const fixture = (stale = false, input = 'unit') =>
  ({
    sheetLayers: {
      card: {
        operations: [
          { operationNumber: 1, seamKeys: [edge.id], outputUnitKey: 'unit' },
          { operationNumber: 2, seamKeys: [host.id], inputKeys: [input] },
        ],
        seams: [
          { seam_key: edge.id, status: 'confirmed', stale },
          { seam_key: host.id, status: 'confirmed' },
        ],
      },
    },
  }) as unknown as ShirtFixture;

it('walks the entire host on each prejoined ply, preserving their earlier registration', () => {
  const stitched = sheetStitches(fixture(), [edge, host]);
  expect(stitched.map((s) => s.id)).toEqual(['pair', 'join-ply', 'join']);
  expect(stitched.map((s) => s.joinedPlyOf)).toEqual([undefined, 'join', 'join']);
  const taken = [edge, host, { ...edge, id: 'join-ply' }];
  expect(sheetStitches(fixture(), taken)).toEqual(taken);
  const walks = stitched.slice(1).map((s) => pairSeamChain(s, 1000));
  for (const w of walks) expect(w.lengthsM).toEqual([0.1, 0.1]);
  const starts = walks.map((w) => w.pairs[0]!.b);
  expect(starts.map((p) => [p.side.pieceId, p.fraction])).toEqual([
    ['b', 1],
    ['a', 0],
  ]);
  expect(host.sideBTail).toHaveLength(1);
});

it('does not combine an edited, skipped, stale or unrelated earlier seam', () => {
  const items: readonly ShirtSeam[] = [edge, host];
  expect(sheetStitches(fixture(), [host])).toEqual([host]);
  expect(sheetStitches(fixture(true), items)).toEqual(items);
  expect(sheetStitches(fixture(false, 'other'), items)).toEqual(items);
  const old = { ...edge, sideA: side('a', 95) };
  expect(sheetStitches(fixture(), [old, host])).toEqual([old, host]);
});

it('sews both plies along all four sections only after verifying both older seams', () => {
  const first = fixture(true).sheetLayers!;
  const card = { ...first.card!, seams: first.card!.seams.map((r) => ({ ...r, stale: true })) };
  const verified = new Set<string>([edge.id, host.id]);
  const f = { ...fixture(), sheetLayers: { ...first, card, verified } };
  const walk: ShirtSeam = {
    ...host,
    sideA: side('u', 12),
    sideATail: [side('v', 25), side('w', 43), side('x', 20)],
  };
  const rows = [edge, walk];
  const stitches = sheetStitches(f, rows).slice(1);
  expect(stitches).toHaveLength(2);
  const outside = pairSeamChain(stitches[0]!, 1000).pairs;
  const inside = pairSeamChain(stitches[1]!, 1000).pairs;
  const stations = (r: typeof outside) => r.map((p) => [p.a.side.pieceId, p.a.fraction]);
  expect(stations(outside)).toEqual(stations(inside));
  expect(outside).toHaveLength(8);
  for (const [k, p] of outside.entries()) {
    expect(p.b.side.pieceId).not.toBe(inside[k]!.b.side.pieceId);
    expect(p.b.fraction + inside[k]!.b.fraction).toBeCloseTo(1);
  }
  for (const id of [edge.id, host.id]) {
    const partial = { ...f, sheetLayers: { ...f.sheetLayers, verified: new Set<string>([id]) } };
    expect(sheetStitches(partial, rows)).toEqual(rows);
  }
  expect(card.seams.every((r) => r.stale)).toBe(true);
});
