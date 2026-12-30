import { describe, expect, it } from 'vitest';
import { section, shapeOffsets } from './studio';
import { solveTargets } from './studio-solve';
import { materialSamples } from './studio-grade';
import { divisionSnap, handlePair, continueStroke, linePath } from './hand-geometry';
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
    expect(path[1]!.y).toBeLessThan(0);
    expect(path.at(-1)).toEqual(pts[1]);
  });
});
