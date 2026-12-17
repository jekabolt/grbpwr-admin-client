import { expect, it } from 'vitest';
import { patternImportDxfPhaseECadTablePieceKeyV1 as featureKey } from 'components/managers/lekalo/vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';
import type { ShirtFixture, ShirtSeam, ShirtSide } from './fixture';
import { pairShirtPatternSeam, useFittingNotches } from './fashioncraft-pattern-seams';
import { fittingAssembly } from './fitting-operations';
import { seamSpacingMm } from './folded-seam';
import { seamForNotchReview } from './sewing';
import { sheetNotchPlans, sheetStitches } from './sheet-plies';
import { tableStitches } from './sheet-stitch-preview';
import { shirtStitches } from './simulation';

function edge(pieceId: string, lengthMm: number): ShirtSide {
  const samples = [
    { x: 0, y: 0 },
    { x: lengthMm, y: 0 },
  ];
  return {
    pieceId,
    lengthMm,
    samples,
    fitSewingSamples: samples,
    vertexIds: ['p', 'q'],
    contourId: pieceId,
    range: [0, 1],
  };
}
const row: ShirtSeam = {
  id: 'plain',
  name: 'plain',
  operationNumber: 1,
  direction: 'reversed',
  proportional: true,
  stitchOn: 'sewing',
  sideA: edge('a', 206),
  sideB: edge('b', 205.4),
};

function build(a = [37, 123], b = [36.8, 122.6], review = false) {
  const features = (mm: number[]) => ({
    notches: mm.map((x) => ({ at: { x, y: 0 }, ranges: [] })),
  });
  const base = {
    pieces: ['a', 'b'].map((pieceId) => ({ pieceId, pieceLineKey: 'line' })),
    pieceFeatures: new Map([
      [featureKey('a', 'line'), features(a)],
      [featureKey('b', 'line'), features(b.map((x) => 205.4 - x))],
    ]),
    seams: [row],
    sheetLayers: {
      card: { seams: [{ seam_key: row.id, status: 'confirmed', review }], operations: [] },
    },
  } as unknown as ShirtFixture;
  return { ...base, sheetLayers: { ...base.sheetLayers!, notchPlans: sheetNotchPlans(base) } };
}

it('registers interior marks between actual grid points on a reversed seam without any omitted rows', () => {
  const src = build(),
    fit = fittingAssembly(src, new Set());
  expect(src.seams[0]!.notchPlan).toBeUndefined();
  const active = fit.seams[0]!;
  expect(useFittingNotches(fit, active)).toBe(true);
  const pattern = pairShirtPatternSeam(
    fit,
    active,
    seamSpacingMm,
    'sewing',
    useFittingNotches(fit, active),
  );
  expect(pattern).toBe(active.notchPlan?.pattern);
  if (pattern.status !== 'matched') throw Error('missing stations');
  const { pairs } = pattern;
  expect(pairs).toHaveLength(Math.ceil(206 / seamSpacingMm) + 1);
  expect(pairs[0]!.b.pointMm.x).toBeCloseTo(205.4);
  expect(pairs.at(-1)!.b.pointMm.x).toBeCloseTo(0);
  for (const [a, b] of [
    [37, 36.8],
    [123, 122.6],
  ] as const) {
    const i = pairs.findIndex((q) => q.a.arcMm > a);
    const first = pairs[i - 1]!,
      last = pairs[i]!;
    const t = (a - first.a.arcMm) / (last.a.arcMm - first.a.arcMm);
    expect(first.b.arcMm + t * (last.b.arcMm - first.b.arcMm)).toBeCloseTo(b, 10);
  }
  for (let i = 1; i < pairs.length; i++)
    for (const k of ['a', 'b'] as const) {
      const d = pairs[i]![k].arcMm - pairs[i - 1]![k].arcMm;
      expect(d).toBeGreaterThan(0);
      expect(d).toBeLessThanOrEqual(seamSpacingMm);
    }
  expect(tableStitches(src, fit)).toEqual(shirtStitches(fit));
  expect(tableStitches(src, fit)).not.toEqual(shirtStitches(src));
  expect(seamForNotchReview(active).notchPlan).toBeUndefined();
  expect(pairShirtPatternSeam(fit, active, seamSpacingMm, 'sewing', false)).not.toBe(pattern);
  expect(pairShirtPatternSeam(fit, active, seamSpacingMm / 2)).not.toBe(pattern);
});

it('preserves manual overrides and ignores plans for removed or replaced paths and marks', () => {
  const src = build();
  expect(sheetStitches(src, [{ ...row }])[0]!.notchPlan).toBeDefined();
  for (const edit of [
    { direction: 'same' },
    { sideA: edge('a', 201) },
    { plannedRatio: 1.01 },
    { proportional: undefined },
    { notchSections: true },
    { stitchOn: 'cut' },
  ] as const) {
    const seam = { ...row, ...edit };
    expect(sheetStitches(src, [seam])).toEqual([seam]);
  }
  expect(sheetStitches(src, [])).toEqual([]);
  const changed = { ...src, pieceFeatures: build([37, 125]).pieceFeatures };
  expect(sheetStitches(changed, [row])).toEqual([row]);
});

it('leaves isolated, symmetric, conflicting, densely spaced and unconfirmed marks alone', () => {
  for (const f of [
    build([55], [54.5]),
    build([35, 171], [35, 170.4]),
    build([33, 125], [52, 122]),
    build([37, 41], [36.8, 40.5]),
    build([37, 123], [37]),
    build(undefined, undefined, true),
  ]) {
    expect(f.sheetLayers.notchPlans.size).toBe(0);
    expect(fittingAssembly(f, new Set())).toBe(f);
  }
});

function splitEdge(join: boolean, marked: boolean, at: number) {
  const part = (pieceId: string) => ({ pieceId, pieceLineKey: 'line' });
  const marks = (mm: number[]) => ({ notches: mm.map((x) => ({ at: { x, y: 0 }, ranges: [] })) });
  const seam = {
    ...row,
    direction: 'same' as const,
    sideA: edge('a', 200),
    sideB: edge('b', 60),
    sideBTail: [edge('c', 140)],
  };
  const f = {
    pieces: ['a', 'b', 'c'].map(part),
    pieceFeatures: new Map([
      [featureKey('a', 'line'), marks([at])],
      [featureKey('b', 'line'), marks(marked ? [60] : [])],
      [featureKey('c', 'line'), marks([])],
    ]),
    seams: [seam],
    sheetLayers: {
      card: {
        seams: [
          { seam_key: seam.id, status: 'confirmed', registerJoin: join, markReferences: ['join'] },
        ],
        operations: [],
      },
    },
  } as unknown as ShirtFixture;
  return { ...f, sheetLayers: { ...f.sheetLayers!, notchPlans: sheetNotchPlans(f) } };
}

it('registers a single mark at both ends of a confirmed panel junction', () => {
  for (const marked of [false, true]) {
    const f = splitEdge(true, marked, 60.15);
    const seam = f.seams[0]!;
    const adjusted = sheetStitches(f, [{ ...seam, sideBTail: [...seam.sideBTail!] }])[0]!;
    const pattern = adjusted.notchPlan?.pattern;
    if (pattern?.status !== 'matched') throw Error('missing registered junction');
    const joint = pattern.pairs.filter((p) => Math.abs(p.b.arcMm - 60) < 1e-6);
    expect(joint.map((p) => p.b.pieceId)).toEqual(['b', 'c']);
    for (const p of joint) expect(p.a.arcMm).toBeCloseTo(60.15);
    const edited = { ...seam, sideBTail: [edge('c', 140)] };
    expect(sheetStitches(f, [edited])[0]!.notchPlan).toBeUndefined();
  }
});

it('does not register an unsupported or distant split', () => {
  expect(splitEdge(false, true, 60.15).sheetLayers.notchPlans.size).toBe(0);
  expect(splitEdge(true, false, 70).sheetLayers.notchPlans.size).toBe(0);
});
