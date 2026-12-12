import { describe, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import { projectEdgeFinishes, type ShirtEdgeFinish } from './edge-finishing';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { applyShirtDrawnMarks, toPieceFraction } from './pattern-marks';
import { applyShirtPieceEdits } from './piece-edits';
import { applyShirtCustomSeams } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';

function rectangle(id: string, width: number) {
  return {
    id,
    name: id,
    outline: [
      [0, 0],
      [width, 0],
      [width, 260],
      [0, 260],
    ].map(([x, y]) => ({ x: x! + 0.000005, y: y! - 0.000015 })),
  };
}

describe('pinked edges next to a sewing operation', () => {
  it.each([
    { folded: false, fabricFold: false },
    { folded: true, fabricFold: false },
    { folded: true, fabricFold: true },
  ])(
    'keeps fitting triangles valid with a 3D hem $folded and a fabric fold $fabricFold',
    async ({ folded, fabricFold }) => {
      const { fixture: draft } = await readShirtDraftProject({
        kind: 'draft',
        id: '00000000-0000-0000-0000-000000000001',
        name: 'Edge finish regression',
        size: 'M',
      });
      const base = applyWorkspacePattern(draft, {
        removed: [],
        pieces: [rectangle('left', 210), rectangle('right', 220)],
      });
      const edgeFinishes: ShirtEdgeFinish[] = [
        { from: 'left:cut:0', to: 'left:cut:1', kind: 'pinked', widthMm: 0 },
      ];
      if (folded) {
        edgeFinishes.push({
          from: 'left:cut:2',
          to: 'left:cut:3',
          kind: 'blind-hem',
          widthMm: 40,
          foldIn3d: true,
        });
      }
      const edited = applyShirtPieceEdits(base, {
        left: { name: 'left', widthMm: 210, heightMm: 260, moves: [], edgeFinishes },
      });
      const sewn = applyShirtCustomSeams(edited, [
        {
          id: 'side',
          name: 'Side seam',
          direction: 'same',
          stitchOn: 'sewing',
          a: { pieceId: 'left', from: 'left:cut:1', to: 'left:cut:2', walkBackward: true },
          b: { pieceId: 'right', from: 'right:cut:3', to: 'right:cut:0', crossesOrigin: true },
        },
      ]);
      const piece = sewn.pieces[0]!;
      const marked = fabricFold
        ? applyShirtDrawnMarks(sewn, [
            {
              id: 'authored-fold',
              mode: 'line',
              pieceId: piece.pieceId,
              guideline: true,
              points: [
                { x: 37, y: 20 },
                { x: 37, y: 210 },
              ].map((point) => toPieceFraction(piece, point)),
              clothFold: { angle: 90, side: 1, toward: 'inside' },
            },
          ])
        : sewn;
      const input = prepareFashionCraftInput(marked, initialFashionCraftPlacements(marked), {
        bodyPositionsM: new Float32Array(48),
        bodyTriangles: new Uint32Array(12),
      });
      expect(input.panels[0]!.vertexCount).toBeGreaterThan(150);
      expect(input.seams[0]!.pairs.length).toBeGreaterThan(10);
      expect(Boolean(input.options?.hemCreases?.length)).toBe(folded);
      expect(Boolean(input.options?.fabricFoldCreases?.length)).toBe(fabricFold);
      for (const edge of input.options?.hemCreases ?? []) {
        expect(
          input.triangles.filter((triangle) => edge.every((v) => triangle.includes(v))),
        ).toHaveLength(2);
      }
      for (const [i, j, k] of input.triangles) {
        const [ax, ay] = input.vertices[i]!.flat;
        const [bx, by] = input.vertices[j]!.flat;
        const [cx, cy] = input.vertices[k]!.flat;
        const twiceArea = Math.abs((bx - ax) * (cy - ay) - (by - ay) * (cx - ax));
        expect(twiceArea).toBeGreaterThan(1e-12);
      }
    },
  );
});

describe('double-turn hem width on imported allowances', () => {
  it.each([0, 10, 20, 25])(
    'uses the full 20 mm allowance when %s mm are already in the cut',
    (existing) => {
      const vertices = [
        { x: 0, y: 0 },
        { x: 210, y: 0 },
        { x: 210, y: 260 },
        { x: 0, y: 260 },
      ].map((pointMm, index) => ({ vertexId: 'v' + index, pointMm }));
      const previousSewing = vertices.map(({ pointMm, vertexId }) => ({
        ...pointMm,
        y: vertexId === 'v2' || vertexId === 'v3' ? pointMm.y - existing : pointMm.y,
      }));
      const { hems, folds, hemShell } = projectEdgeFinishes(
        vertices,
        0,
        [
          {
            from: 'v2',
            to: 'v3',
            kind: 'double-hem',
            widthMm: 10,
            foldIn3d: true,
          },
        ],
        previousSewing,
      );
      expect(hems).toHaveLength(1);
      expect(hems[0]!.turns).toBe(2);
      expect(hems[0]!.cut[0].y - hems[0]!.sewing[0].y).toBeCloseTo(20);
      expect(folds[1]!.pts[0]!.y - folds[0]!.pts[0]!.y).toBeCloseTo(10);
      if (existing)
        expect(Math.max(...hemShell!.map(({ y }) => y))).toBeCloseTo(260 - Math.min(existing, 20));
    },
  );
});
