import { describe, expect, it } from 'vitest';
import { readShirtDraftProject } from '../draft-project';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from '../fashioncraft-input';
import { applyShirtDrawnMarks, toPieceFraction } from '../pattern-marks';
import { applyWorkspacePattern } from '../workspace-pieces';
import { SELF_GAP } from './gpu-fit-shared';
import { preFoldGrips } from './pre-fold-hold';
import { previewMesh } from '../pre-fold-preview';
import { turnPoint, type Turn } from './pre-fold-start';
import { stackBands, FoldStackError } from './stack-bands';

const pitch = 0.002;
function crease(x: number, side: 1 | -1, toward: Turn['toward']): Turn {
  return {
    path: [
      [x, 0.08],
      [x, 0],
    ],
    angle: 180,
    widthM: (Math.PI * pitch) / 2,
    side,
    toward,
  };
}
const stack = [
  crease(0, -1, 'outside'),
  crease(-0.02, -1, 'outside'),
  crease(0.02, 1, 'inside'),
  crease(0.06, 1, 'inside'),
  crease(0.08, 1, 'outside'),
];
const outline = [
  [-0.06, 0],
  [0.1, 0],
  [0.1, 0.08],
  [-0.06, 0.08],
] as const;
describe('adjacent full folds', () => {
  it('wraps nested returns without sliding either end or stretching the cloth', () => {
    const bands = stackBands(stack, outline)!;
    expect(bands.map((b) => Math.round(b.widthM / stack[0]!.widthM))).toEqual([1, 5, 3, 1, 1]);
    const at = (x: number) => turnPoint([x, 0.04], stack, 0, undefined, bands);
    for (const x of [-0.06, 0.1]) expect(at(x).x).toBeCloseTo(-0.02, 12);
    const heights = [-0.04, -0.01, 0.01, 0.04, 0.07, 0.09].map((x) => Math.round(at(x).z / pitch));
    expect(heights).toEqual([4, -1, 0, 3, 2, 1]);
    const step = pitch / 10;
    const pts = Array.from({ length: 801 }, (_, i) => at(i * step - 0.06));
    let longest = 0,
      gap = Infinity;
    for (let i = 1; i < pts.length; i++) {
      longest = Math.max(longest, pts[i]!.distanceTo(pts[i - 1]!));
      for (let j = 0; j <= i - Math.ceil(stack[0]!.widthM / step); j++)
        gap = Math.min(gap, pts[i]!.distanceTo(pts[j]!));
    }
    expect(longest).toBeCloseTo(step, 12);
    // The opposite point of a sampled section can lie halfway between samples.
    expect(gap).toBeGreaterThanOrEqual(pitch - Number.EPSILON);
    expect(gap).toBeLessThanOrEqual(Math.hypot(pitch, step / 2));
  });
  it('keeps the result when guide direction and side are reversed together', () => {
    const other = stack.map(
      (t): Turn => ({ ...t, path: [...t.path].reverse(), side: t.side === 1 ? -1 : 1 }),
    );
    const a = stackBands(stack, outline),
      b = stackBands(other, outline);
    for (let i = 0; i < 161; i++) {
      const point = [i / 1000 - 0.06, 0.04] as const;
      expect(
        turnPoint(point, stack, 0, undefined, a).distanceTo(
          turnPoint(point, other, 0, undefined, b),
        ),
      ).toBeCloseTo(0, 12);
    }
  });
  it('resolves every return at the free boundary as well as inside the simulation mesh', async () => {
    const { fixture: draft } = await readShirtDraftProject({
      kind: 'draft',
      id: '00000000-0000-0000-0000-000000000033',
      name: 'Folded strip',
      size: 'M',
    });
    const base = applyWorkspacePattern(draft, {
      removed: [],
      pieces: [
        {
          id: 'strip',
          name: 'Strip',
          outline: outline.map(([x, y]) => ({ x: x * 1000, y: y * 1000 })),
        },
      ],
    });
    const piece = base.pieces[0]!;
    const marks = stack.map(({ path, side, toward, angle }, i) => ({
      pieceId: piece.pieceId,
      id: String(i),
      mode: 'line' as const,
      guideline: true,
      points: path.map(([x, y]) => toPieceFraction(piece, { x: x * 1000, y: y * 1000 })),
      clothFold: { side, toward, angle, preFold: true, beforeSewing: true },
    }));
    const scene = prepareFashionCraftInput(
      applyShirtDrawnMarks(base, marks),
      initialFashionCraftPlacements(base),
      { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) },
      { onSewingLine: true },
    );
    const step = scene.fabric!.thicknessMm / 1000 + SELF_GAP;
    const profile = scene.foldLines!.map((line) => ({ ...line, widthM: (Math.PI * step) / 2 }));
    expect(profile).toHaveLength(stack.length);
    const uv = Float32Array.from(scene.vertices.flatMap((p) => [...p.flat]));
    const bands = stackBands(
      profile,
      scene.vertices.map((p) => p.flat),
    );
    const points = scene.vertices.map(({ flat }) => turnPoint(flat, profile, 0, undefined, bands));
    const indices = scene.triangles.flat();
    const mesh = {
      uv,
      indices,
      positions: Float32Array.from(points.flatMap((p) => [...p.toArray(), 1])),
    };
    const supports = preFoldGrips(
      mesh,
      [{ id: piece.pieceId, vertexStart: 0, vertexCount: points.length }],
      profile,
      step,
    );
    expect(supports.length).toBeGreaterThan(0);
    expect(
      new Set(supports.map((g) => [g.outerVertex, ...g.lowerTriangle].join(','))).size,
    ).toEqual(supports.length);
    // A quarter-circle is the coarsest arc chord in this fixture.
    const ratio = Math.sin(Math.PI / 4) / (Math.PI / 4);
    let shortest = 1;
    for (const face of scene.triangles)
      for (const [i, v] of face.entries()) {
        const w = face[(i + 1) % 3]!,
          a = scene.vertices[v]!.flat,
          b = scene.vertices[w]!.flat;
        shortest = Math.min(
          shortest,
          points[v]!.distanceTo(points[w]!) / Math.hypot(a[0] - b[0], a[1] - b[1]),
        );
      }
    expect(shortest).toBeCloseTo(ratio, 9);
  });
  it('leaves partial and nonparallel bends on the ordinary path', () => {
    expect(stackBands([...stack, { ...stack[0]!, angle: 90 }])).toBeUndefined();
    expect(
      stackBands([
        {
          ...stack[0]!,
          path: [
            [0, 0.08],
            [0.01, 0],
          ],
        },
        ...stack.slice(1),
      ]),
    ).toBeUndefined();
  });
  it('reports the missing clearance and keeps the original directions', () => {
    const turns = [0, 0.02, 0.05].map((x) => crease(x, 1, 'inside'));
    expect(() =>
      stackBands(turns, [
        [-0.02, 0],
        [0.06, 0],
      ]),
    ).toThrow(FoldStackError);
    expect(() => stackBands([...stack].reverse(), outline)).toThrow(/fixed strip/);
    expect(() =>
      stackBands(stack, [
        [-0.06, 0],
        [0.0801, 0],
      ]),
    ).toThrow(/fabric/);
    expect(stackBands(stack, outline)).toHaveLength(stack.length);
  });
  it('fills the complete sewing contour even with a crease ending in the middle of a boundary edge', () => {
    const vertices = outline.map(([x, y]) => ({ pointMm: { x: x * 1000, y: y * 1000 } }));
    for (const turns of [[crease(0, 1, 'inside')], stack]) {
      const mesh = previewMesh([{ vertices }], turns)!;
      let area = 0;
      for (let i = 0; i < mesh.indices.length; i += 3) {
        const a = mesh.flat[mesh.indices[i]!]!,
          b = mesh.flat[mesh.indices[i + 1]!]!,
          c = mesh.flat[mesh.indices[i + 2]!]!;
        area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) / 2;
      }
      expect(area).toBeCloseTo(160 * 80, 6);
    }
    expect(previewMesh([{ vertices }], [...stack].reverse())).toBeUndefined();
  });
});
