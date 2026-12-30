import { describe, expect, it } from 'vitest';
import { dist } from 'lib/grade-map/geom';
import { curvaturePath, removalDeviation, parameters } from './contour-cubic';
import { handleMove } from './contour-geometry';
import { penPath } from './hand-geometry';
import {
  editWorkspaceCurve,
  editWorkspaceOutline,
  sampleWorkspaceCubic,
  workspacePatternSchema,
  type WorkspacePatternPiece,
} from './workspace-pieces';

const a = { x: 0, y: 0 },
  b = { x: 100, y: 0 };
const c = {
  startId: 'p0',
  endId: 'p20',
  startControl: { x: 18, y: 40 },
  endControl: { x: 80, y: 26 },
};
const at = (t: number) => sampleWorkspaceCubic(a, c.startControl, c.endControl, b, t);
const outline = [
  ...Array.from({ length: 21 }, (_, i) => at(i / 20)),
  { x: 100, y: -60 },
  { x: 0, y: -60 },
];
const ids = outline.map((_, i) => 'p' + i);
const piece: WorkspacePatternPiece = {
  id: 'side',
  name: 'Side',
  outline,
  outlineVertexIds: ids,
  outlineCurves: [c],
};
it('keeps legacy corner annotations while refusing unknown piece fields', () => {
  const saved = { ...piece, cornerIds: ['p0', 'p20'] };
  const draft = (p: unknown) => ({ removed: [], pieces: [p] });
  expect(workspacePatternSchema.parse(draft(saved)).pieces[0]).toEqual(saved);
  expect(workspacePatternSchema.safeParse(draft({ ...saved, cornerIds: [null] })).success).toBe(
    false,
  );
  expect(workspacePatternSchema.safeParse(draft({ ...saved, unknown: true })).success).toBe(false);
});

function verify(p: WorkspacePatternPiece) {
  const names = p.outlineVertexIds!,
    n = names.length;
  for (const curve of p.outlineCurves!) {
    const start = names.indexOf(curve.startId),
      end = names.indexOf(curve.endId);
    parameters(curve, (end - start + n) % n).forEach((t, i) => {
      const q = sampleWorkspaceCubic(
        p.outline[start]!,
        curve.startControl,
        curve.endControl,
        p.outline[end]!,
        t,
      );
      expect(dist(q, p.outline[(start + i) % n]!)).toBeLessThan(1e-8);
    });
  }
}
describe('Contour curves', () => {
  it.each([0, 5, 7, 19])(
    'preserves both controls when splitting after station %i and undoing',
    (index) => {
      const t = (index + 0.31) / 20;
      const split = editWorkspaceOutline(piece, ids[index]!, 'split', a, 0.31, 'new');
      expect(split.outlineCurves).toHaveLength(2);
      expect(dist(split.outline[index + 1]!, at(t))).toBeLessThan(1e-8);
      const p = workspacePatternSchema.parse({ pieces: [split], removed: [] }).pieces[0]!;
      verify(p);
      for (let i = 0; i <= 100; i++) {
        const v = i / 100,
          left = v <= t,
          curve = p.outlineCurves![left ? 0 : 1]!;
        expect(
          dist(
            sampleWorkspaceCubic(
              left ? a : at(t),
              curve.startControl,
              curve.endControl,
              left ? at(t) : b,
              left ? v / t : (v - t) / (1 - t),
            ),
            at(v),
          ),
        ).toBeLessThan(1e-8);
      }
      const joined = editWorkspaceOutline(p, 'new', 'delete', a);
      expect(joined.outline).toEqual(outline);
      expect(joined.outlineCurves).toHaveLength(1);
      verify(joined);
    },
  );
  it('keeps stations for repeated insertions across the closing edge and a handle drag', () => {
    const p = {
      ...piece,
      outline: [...outline.slice(9), ...outline.slice(0, 9)],
      outlineVertexIds: [...ids.slice(9), ...ids.slice(0, 9)],
    };
    const first = editWorkspaceOutline(p, 'p8', 'split', a, 0.26, 'first');
    const second = editWorkspaceOutline(first, 'first', 'split', a, 0.2, 'second');
    verify(second);
    const changed = editWorkspaceCurve(second, 2, 'endControl', { x: 71, y: 32 }, a);
    verify(changed);
    verify(editWorkspaceOutline(changed, 'p17', 'delete', a));
  });
  it('measures maximum change around the closing vertex and skips flat curvature', () => {
    expect(removalDeviation([{ x: 45, y: 6 }, a, b], 0)).toBe(6);
    expect(removalDeviation([a, { x: 10, y: 0 }, b], 1)).toBe(0);
    expect(curvaturePath([a, b], 0.5)).toBe('');
    expect(curvaturePath(outline.slice(0, 21), 0.5)).toMatch(/^M/);
  });
  it('matches the on-canvas handle preview to the material stations after a split', () => {
    const split = editWorkspaceOutline(piece, 'p7', 'split', a, 0.11, 'added');
    const to = { x: 70, y: 30 };
    const moved = editWorkspaceCurve(split, 1, 'endControl', to, a);
    const stations = split.outline.map((pointMm, i) => ({
      pointMm,
      vertexId: split.outlineVertexIds[i]!,
      normalizedArc: i / split.outline.length,
    }));
    const edit = handleMove(
      stations,
      [{ curve: split.outlineCurves![1]!, handle: 'endControl', to }],
      true,
    );
    stations.forEach(({ pointMm, vertexId }, i) => {
      const shift = edit.offsets?.find((s) => s.vertexId === vertexId);
      expect(
        dist(
          { x: pointMm.x + (shift?.dx ?? 0), y: pointMm.y + (shift?.dy ?? 0) },
          moved.outline[i]!,
        ),
      ).toBeLessThan(1e-8);
    });
  });
  it('rejects invalid station parameters instead of shifting the next edit', () => {
    for (const ts of [
      [0, 1],
      [0, ...Array(19).fill(0.2), 1],
      Array.from({ length: 21 }, (_, i) => i / 21),
    ]) {
      const shape = { ...piece, outlineCurves: [{ ...c, parameters: ts }] };
      expect(workspacePatternSchema.safeParse({ removed: [], pieces: [shape] }).success).toBe(
        false,
      );
    }
  });
  it('moves one tangent without changing the other half of a pen stroke', () => {
    const knot = { x: 50, y: 10, tangent: { x: 15, y: 0 } };
    const both = penPath([a, knot, b], false),
      one = penPath([a, { ...knot, incoming: { x: 12, y: 14 } }, b], false);
    const tail = (line: typeof both) => line.slice(line.findIndex((q) => dist(q, knot) < 1e-8));
    expect(tail(one)).toEqual(tail(both));
    expect(one).not.toEqual(both);
  });
});
