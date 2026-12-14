import { expect, it } from 'vitest';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import { seamSpacingMm } from './folded-seam';
import { sheetStitches } from './sheet-plies';
import { tableStitches } from './sheet-stitch-preview';
import { foldedStitchEdges } from './sheet-fold-plies';

function edge(pieceId: string, width: number): ShirtSide {
  const samples = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
  ];
  return {
    pieceId,
    contourId: pieceId,
    range: [0, 1],
    vertexIds: ['a', 'b'],
    lengthMm: Math.abs(width),
    samples,
    fitSewingSamples: samples,
  };
}

const join: ShirtSeam = {
  id: 'join',
  name: 'join',
  operationNumber: 2,
  stitchOn: 'sewing',
  proportional: true,
  direction: 'reversed',
  sideA: edge('turn', 42),
  sideATail: [edge('next', 67)],
  sideB: edge('mate', 110),
};
const turn = {
  id: 'axis',
  pieceId: 'turn',
  mode: 'line',
  points: [
    { x: 0.5, y: 0 },
    { x: 0.5, y: 1 },
  ],
  clothFold: {
    side: 1,
    toward: 'inside',
    preFold: true,
    beforeSewing: true,
    angle: 180,
    pressWeight: 1,
  },
};

function workspace({ approval = true, after = false, mirror = true } = {}) {
  const vertices = [
    [-42, 0],
    [42, 0],
    [42, 72],
    [-42, 72],
  ].map(([x, y]) => ({ pointMm: { x, y } }));
  const panel = {
    pieceId: 'turn',
    pieceLineKey: 'line',
    cameraMm: { minX: -42, maxX: 42, minY: 0, maxY: 72 },
    contours: [{ role: 'sewing-boundary', closed: true, vertices }],
  };
  return {
    pieces: [panel],
    tableProjection: { pieces: [panel] },
    pieceFeatures: new Map(),
    seams: [join],
    authoredPatternMarks: mirror ? [turn] : [],
    sheetLayers: {
      folds: [turn],
      card: {
        operations: [
          { operationNumber: after ? 3 : 1, foldKeys: ['axis'] },
          { operationNumber: 2, seamKeys: ['join'] },
        ],
        seams: [
          { seam_key: 'join', status: 'confirmed', throughFold: approval ? 'axis' : undefined },
        ],
      },
    },
  } as unknown as ShirtFixture;
}

it('shares the original mate stations and keeps the following panel and crease out of the extra pass', () => {
  const f = workspace();
  const original = pairShirtPatternSeam(f, join, seamSpacingMm, 'sewing', false);
  expect(original.status).toBe('matched');
  if (original.status !== 'matched') return;
  const rows = sheetStitches(f, [join]);
  const extra = rows[0]!;
  expect(rows).toEqual([extra, join]);
  const next = pairShirtPatternSeam(f, extra, seamSpacingMm, 'sewing', false);
  expect(next.status).toBe('matched');
  if (next.status !== 'matched') return;
  const first = original.pairs.filter((p) => p.a.pieceId === 'turn' && p.a.pointMm.x > 0);
  expect(next.pairs.length).toBeGreaterThan(1);
  expect(next.pairs.map((p) => p.b.pointMm)).toEqual(first.map((p) => p.b.pointMm));
  next.pairs.forEach((p, i) => expect(p.a.pointMm.x).toBeCloseTo(-first[i]!.a.pointMm.x));
  expect(next.chainMetrics.weightsM.reduce((a, b) => a + b, 0)).toBeCloseTo(
    (next.chainMetrics.lengthsM[0] + next.chainMetrics.lengthsM[1]) / 2,
    10,
  );
  expect(sheetStitches(f, rows)).toEqual(rows);
});

it('draws the approved second ply from its real stations without renumbering the original guides', () => {
  const f = workspace();
  const seams = sheetStitches(f, [join]);
  const first = tableStitches(f, { seams: [join] });
  const both = tableStitches(f, { seams });
  const edges = foldedStitchEdges({ seams });
  expect([...edges.keys()]).toEqual([join.id]);
  expect(edges.get(join.id)).toMatchObject({ side: 'A', part: seams[0]!.sideA });
  expect(foldedStitchEdges({ seams: seams.slice(0, 1) }).size).toBe(0);
  const extra = seams[0]!.foldPly!.pairs;
  expect(both).toHaveLength(first.length + extra.length);
  expect(both.slice(0, first.length)).toEqual(first);
  expect(both.every((p, i) => p.seamId === join.id && p.sourcePairIndex === i)).toBe(true);
  for (const [i, pair] of extra.entries()) {
    const station = both[first.length + i]!;
    expect(station.sideA.positionMm).toEqual([pair.a.pointMm.x, pair.a.pointMm.y]);
    expect(station.sideB.positionMm).toEqual([pair.b.pointMm.x, pair.b.pointMm.y]);
  }
  expect(tableStitches(f, { seams: seams.slice(0, 1) })).toEqual(first);
  expect(tableStitches(f, { seams: [] })).toEqual(first);
});

it('respects approval, operation order, deleted or edited folds and manual seams', () => {
  for (const f of [
    workspace({ approval: false }),
    workspace({ after: true }),
    workspace({ mirror: false }),
    {
      ...workspace(),
      authoredPatternMarks: [{ ...turn, skipFitting: true }],
    } as unknown as ShirtFixture,
    {
      ...workspace(),
      authoredPatternMarks: [
        {
          ...turn,
          points: [
            { x: 0.49, y: 0 },
            { x: 0.5, y: 1 },
          ],
        },
      ],
    } as unknown as ShirtFixture,
  ]) {
    expect(sheetStitches(f, [join])).toEqual([join]);
  }
  for (const s of [
    { ...join, skipFoldMirror: true as const },
    { ...join, stitchOn: 'cut' as const },
    { ...join, sideA: { ...join.sideA, fitSewingSamples: undefined } },
  ]) {
    expect(sheetStitches(workspace(), [s])).toEqual([s]);
  }
  expect(sheetStitches(workspace(), [])).toEqual([]);
});

it('does not re-sew an existing reflected edge', () => {
  const existing = { ...join, id: 'other', sideA: edge('turn', -42), sideATail: undefined };
  const rows = [existing, join];
  expect(sheetStitches(workspace(), rows)).toEqual(rows);
});
