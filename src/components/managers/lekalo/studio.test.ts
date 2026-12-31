import { sameCut } from './studio-check';
import { describe, expect, it } from 'vitest';
import { copyProfile } from './desk-copy-curve';
import { section, shapeOffsets, spreadPlan } from './studio';
import { solveTargets } from './studio-solve';
import { materialSamples } from './studio-grade';
import { divisionSnap, handlePair, continueStroke, continueNodes, linePath } from './hand-geometry';
import type { Rule } from './desk-rule-schema';
import { dist } from 'lib/grade-map/geom';
const ring = [
  [0, 0],
  [120, 0],
  [120, 100],
  [120, 200],
  [0, 200],
  [0, 100],
].map(([x, y], i) => ({ pointMm: { x: x!, y: y! }, vertexId: String(i) }));
describe('Canvas construction', () => {
  it('offsets by physical distance independent of traversal, tap order and winding', () => {
    for (const r of [ring, [...ring].reverse()])
      for (const keys of [
        ['0', '1'],
        ['1', '0'],
      ]) {
        const result = shapeOffsets(r, keys, 'parallel', 5, false);
        expect(result.size).toBe(2);
        expect(result.get('0')).toEqual({ x: 0, y: -5 });
      }
    expect(section(ring, ['0', '1'], true).length).toBe(6);
  });
  it('matches curves in sewing order and mirrors across the chord without moving the endpoints', () => {
    const a = [
        { x: 0, y: 0 },
        { x: 5, y: 2 },
        { x: 10, y: 0 },
      ],
      b = [
        { x: 10, y: 0 },
        { x: 10, y: 3 },
        { x: 10, y: 20 },
      ];
    const same = copyProfile(a, b, false, false),
      mirrored = copyProfile([...a].reverse(), b, true, true);
    expect(same.sourceMm).toEqual([0, 3, 10, 20]);
    expect(same.points[2]!.x).toBeCloseTo(6);
    expect(mirrored.points[2]!.x).toBeCloseTo(14);
    expect(mirrored.points.at(-1)).toEqual(b.at(-1));
    expect(() => copyProfile(a, a, false, false)).toThrow('already');
  });
  it('opens multiple slashes on either fixed side with parallel or hinged cuts', () => {
    const panel = [
      [0, 0],
      [40, 0],
      [80, 0],
      [120, 0],
      [120, 200],
      [80, 200],
      [40, 200],
      [0, 200],
    ].map(([x, y], i) => ({ pointMm: { x: x!, y: y! }, vertexId: String(i) }));
    for (const flip of [true, false])
      for (const insert of [true, false]) {
        const result = spreadPlan(panel, ['1', '6', '2', '5'], 12, insert, flip);
        expect(result.insertions.length).toBe(insert ? 4 : 2);
        for (const v of result.insertions) {
          const first = result.targets.get(v.key) ?? panel[Number(v.key)]!.pointMm;
          expect(dist(v.target, first)).toBeCloseTo(12);
        }
      }
    expect(() => spreadPlan(panel, ['1', '5', '2', '6'], 5, false, true)).toThrow(/cross/);
  });
  it('handles signed shortening and changes the moving side', () => {
    expect(shapeOffsets(ring, ['5', '2'], 'length', -10, false).get('3')?.y).toBe(190);
    expect(shapeOffsets(ring, ['5', '2'], 'length', -10, true).get('0')?.y).toBe(10);
    expect(() => shapeOffsets(ring, ['0', '1'], 'length', 20, false)).toThrow('opposite');
  });
  it('keeps pivot fixed and tapers from zero', () => {
    const turn = shapeOffsets(ring, ['0', '1'], 'pivot', 90, false);
    expect(turn.has('0')).toBe(false);
    expect(turn.get('1')?.y).toBeCloseTo(120);
    expect(shapeOffsets(ring, ['1', '3'], 'taper', 10, false).get('2')?.x).toBeCloseTo(125);
  });
  it('maps repeated inserts by material distance, excluding earlier fitting changes', () => {
    const inserted = [
      ring[0]!,
      { vertexId: 'a', pointMm: { x: 30, y: 0 } },
      { vertexId: 'b', pointMm: { x: 60, y: 0 } },
      ...ring.slice(1),
    ];
    const result = materialSamples(ring, inserted, ring);
    expect(result.samples.map((s) => s.ratio)).toEqual([0.25, 1 / 3]);
    expect(() => materialSamples(ring, inserted.slice(1), ring)).toThrow('source');
  });
  it('projects free neighbours, preserves fixed anchors and rejects contradictions', () => {
    const fixed: Rule = {
      id: 'a',
      pieceId: 'back',
      label: 'Side',
      spec: { kind: 'point', at: '0', sewing: false },
      values: [0, 0],
    };
    const length: Rule = {
      ...fixed,
      id: 'b',
      spec: {
        kind: 'length',
        watch: {
          id: 'b',
          parts: [
            {
              mode: 'distance',
              a: { from: '0', to: '0', ratio: 0 },
              b: { from: '1', to: '1', ratio: 0 },
              pieceId: 'back',
              sewing: false,
            },
          ],
        },
      },
      values: [120],
    };
    const targets = shapeOffsets(ring, ['0', '1'], 'parallel', 10, false);
    const result = solveTargets(ring, targets, [fixed, length], 'back', false);
    expect(result.has('0')).toBe(false);
    expect(dist(ring[0]!.pointMm, result.get('1')!)).toBeCloseTo(120, 4);
    expect(() =>
      solveTargets(ring, targets, [fixed, length, { ...length, values: [130] }], 'back', false),
    ).toThrow('conflict');
  });
  it('keeps a pinned length around a corner, across the ring origin, in both directions', () => {
    for (const reverse of [false, true]) {
      const a = { from: '5', to: '5', ratio: 0 },
        b = { from: '1', to: '1', ratio: 0 };
      const rule: Rule = {
        id: 'side',
        pieceId: 'back',
        label: 'Side',
        spec: {
          kind: 'length',
          watch: {
            id: 'pin',
            parts: [
              {
                mode: 'along',
                pieceId: 'back',
                sewing: false,
                a: reverse ? b : a,
                b: reverse ? a : b,
                reverse,
              },
            ],
          },
        },
        values: [220],
      };
      const move = new Map([['1', { x: 130, y: 5 }]]);
      const result = solveTargets(ring, move, [rule], 'back', false);
      const at = (i: number) => result.get(String(i)) ?? ring[i]!.pointMm;
      expect(dist(at(5), at(0)) + dist(at(0), at(1))).toBeCloseTo(220, 3);
      expect(at(1)).toEqual(move.get('1'));
    }
  });
  it('holds a chosen snap, preserves opposite handle length and continues tangents', () => {
    const q = { x: 0, y: 0, tangent: { x: 5, y: 0 }, incoming: { x: 2, y: 0 } };
    expect(handlePair(q, 'out', { x: 0, y: 4 }, 'aligned').incoming).toEqual({ x: 0, y: 2 });
    expect(handlePair(q, 'out', { x: 0, y: 4 }, 'free').incoming).toEqual(q.incoming);
    expect(divisionSnap(51, 200, 1)?.label).toBe('1/4');
    expect(divisionSnap(69, 200, 1)?.label).toBe('1/3');
    const pts = ring.map((v) => v.pointMm);
    const path = continueStroke(
      linePath(pts.slice(0, 2)),
      [{ x: 60, y: -40 }],
      true,
      true,
      linePath([...pts, pts[0]!]),
    );
    const corner = continueNodes(
      linePath(pts.slice(0, 2)),
      [{ x: 60, y: -40 }],
      true,
      true,
      linePath([...pts, pts[0]!]),
    );
    expect(corner[0]?.outgoing).toBeUndefined();
    expect(corner.at(-1)?.incoming).toBeUndefined();
    const smooth = continueNodes(
      linePath(pts.slice(0, 2)),
      [{ x: 60, y: -40 }],
      true,
      true,
      linePath([{ x: -30, y: -10 }, ...pts, { x: -30, y: -10 }]),
    );
    expect(smooth[0]?.outgoing?.y).toBeGreaterThan(0);
    expect(path[1]!.y).toBeLessThan(0);
    expect(path.at(-1)).toEqual(pts[1]);
  });
});

it('checks DXF geometry in the written frame even with identical area and perimeter', () => {
  const a = [
    { x: 0, y: 0 },
    { x: 40, y: 0 },
    { x: 0, y: 50 },
  ];
  expect(sameCut(a, [a[2]!, a[1]!, { x: 20, y: 0 }, a[0]!, a[2]!])).toBe(true);
  expect(
    sameCut(
      a,
      a.map((v) => ({ ...v, x: 40 - v.x })),
    ),
  ).toBe(false);
  expect(
    sameCut(
      a,
      a.map((v) => ({ ...v, x: 0.1 + v.x })),
    ),
  ).toBe(false);
});

it.each([
  [
    'trouser',
    [
      [0, 0],
      [190, 10],
      [210, 160],
      [285, 245],
      [220, 950],
      [10, 950],
      [20, 400],
    ],
  ],
  [
    'coat',
    [
      [0, 0],
      [80, 20],
      [225, 55],
      [195, 115],
      [209, 212],
      [275, 240],
      [310, 840],
      [0, 840],
    ],
  ],
  [
    'dress',
    [
      [0, 0],
      [110, 32],
      [114, 150],
      [182, 198],
      [143, 395],
      [380, 1150],
      [0, 1150],
    ],
  ],
] as const)(
  'keeps the %s silhouette stable under mirrored drafting and reversed traversal',
  (_, profile) => {
    const stations = profile.map(([x, y], i) => ({ pointMm: { x, y }, vertexId: String(i) }));
    for (const op of ['parallel', 'taper', 'pivot', 'mirror'] as const) {
      const normal = shapeOffsets(stations, ['1', '3'], op, 5, false);
      const other = shapeOffsets([...stations].reverse(), ['1', '3'], op, 5, false);
      expect([...other]).toEqual([...normal]);
      const reflected = stations.map((v) => ({ ...v, pointMm: { ...v.pointMm, x: -v.pointMm.x } }));
      const mirror = shapeOffsets(reflected, ['1', '3'], op, op === 'pivot' ? -5 : 5, false);
      for (const [id, p] of normal) {
        expect(mirror.get(id)?.x).toBeCloseTo(-p.x, 6);
        expect(mirror.get(id)?.y).toBeCloseTo(p.y, 6);
      }
    }
  },
);
