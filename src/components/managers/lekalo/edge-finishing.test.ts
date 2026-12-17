import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import { projectEdgeFinishes, type ShirtEdgeFinish } from './edge-finishing';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { applyShirtDrawnMarks, toPieceFraction } from './pattern-marks';
import { prepareLekaloShirtFixture } from './fixture';
import { finishEdgeFromHit } from './finishing-pick';
import { applyShirtPieceEdits, shirtPieceDimensions } from './piece-edits';
import { applyShirtCustomSeams, shirtStitchingContour } from './sewing';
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

const source = process.env.LEKALO_SHIRT_TEST_DXF;

it.skipIf(!source)(
  'preserves both sewing lines when reopening a single turn along the lower edges',
  async () => {
    const fixture = await prepareLekaloShirtFixture(
      Uint8Array.from(await readFile(source!)).buffer,
    );
    const { button, hole } = fixture.panelLayout!.buttonRow!;
    // Pick on either side of the opening, including all segments selected by the editor.
    for (const [pieceId, index] of [
      [button, 6],
      [hole, 177],
    ] as const) {
      const piece = fixture.pieces.find((p) => p.pieceId === pieceId)!;
      const ring = piece.contours[0].vertices;
      const { segments } = finishEdgeFromHit(fixture, { piece, index, ratio: 0.5 });
      const edgeFinishes = segments.map((from) => {
        const i = ring.findIndex((v) => v.vertexId === from);
        return {
          from,
          to: ring[(i + 1) % ring.length]!.vertexId,
          kind: 'single-hem' as const,
          widthMm: 18,
        };
      });
      const edited = applyShirtPieceEdits(fixture, {
        [pieceId]: { name: pieceId, ...shirtPieceDimensions(piece), moves: [], edgeFinishes },
      });
      expect(edited.authoredFinishes?.get(pieceId)).toEqual(edgeFinishes);
      expect(shirtStitchingContour(edited, pieceId)).toEqual(
        shirtStitchingContour(fixture, pieceId),
      );
    }
  },
  30_000,
);

it('keeps a split straight edge on the sewing line when imported offsets differ below one grid unit', () => {
  const vertices = [
    [0, 0],
    [100, 0],
    [200, 0.00002],
    [200, 100],
    [0, 100],
  ].map(([x, y], i) => ({ vertexId: String(i), pointMm: { x: x!, y: y! } }));
  const edges = ['0', '1'].map((from, i) => ({
    from,
    to: String(i + 1),
    kind: 'single-hem' as const,
    widthMm: 18,
  }));
  const previous = [
    { x: 0, y: 10 },
    { x: 200, y: 10 },
    { x: 200, y: 100 },
    { x: 0, y: 100 },
  ];
  const output = projectEdgeFinishes(vertices, 0, edges, previous);
  expect(output.sewing).toEqual(vertices.map((p) => p.pointMm));
  expect(output.folds.length).toBeGreaterThan(0);
});

describe('pinked edges next to a sewing operation', () => {
  it('keeps the original stitch contour and contact settings for a double turn', async () => {
    const { fixture: draft } = await readShirtDraftProject({
      kind: 'draft',
      id: '00000000-0000-0000-0000-000000000001',
      name: 'Edges',
      size: 'M',
    });
    const base = applyWorkspacePattern(draft, { removed: [], pieces: [rectangle('left', 210)] });
    const deep = applyShirtPieceEdits(base, {
      left: {
        name: 'left',
        widthMm: 210,
        heightMm: 260,
        moves: [],
        edgeFinishes: [
          { from: 'left:cut:2', to: 'left:cut:3', kind: 'double-hem', widthMm: 4, foldIn3d: true },
        ],
      },
    });
    const layout = (value: typeof base) =>
      prepareFashionCraftInput(
        value,
        initialFashionCraftPlacements(value),
        {
          bodyPositionsM: new Float32Array(48),
          bodyTriangles: new Uint32Array(12),
        },
        { onSewingLine: true },
      );
    expect(deep.authoredHems?.has('left')).toBe(true);
    expect(layout(deep)).toEqual(layout(base));
  });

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
      const net = prepareFashionCraftInput(
        marked,
        initialFashionCraftPlacements(marked),
        {
          bodyPositionsM: new Float32Array(48),
          bodyTriangles: new Uint32Array(12),
        },
        { onSewingLine: true },
      );
      const flatY = (scene: typeof input) =>
        scene.vertices
          .slice(
            scene.panels[0]!.vertexStart,
            scene.panels[0]!.vertexStart + scene.panels[0]!.vertexCount,
          )
          .map(({ flat }) => flat[1]);
      // sewn on the sewing line, the piece ends on its finished hem edge and folds no hem
      expect(Math.max(...flatY(net))).toBeCloseTo(0.26, 4);
      expect(net.options?.hemCreases).toBeUndefined();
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
