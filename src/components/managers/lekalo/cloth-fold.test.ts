import { describe, expect, it } from 'vitest';
import {
  FOLD_NODE_WELD_MM,
  foldCloth,
  pleatClothFolds,
  resolveFoldAxis,
  type ClothFold,
  type ClothFoldLine,
} from './cloth-fold';
import { readShirtDraftProject } from './draft-project';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { applyShirtDrawnMarks, toPieceFraction } from './pattern-marks';
import { applyWorkspacePattern } from './workspace-pieces';

const panel = [
  { x: 0, y: 0 },
  { x: 100, y: 0 },
  { x: 100, y: 120 },
  { x: 0, y: 120 },
];
const path = [
  { x: 10, y: 20 },
  { x: 10, y: 100 },
];
const fold: ClothFold = { side: 1, angle: 90, toward: 'inside' };
const line: ClothFoldLine = { id: 'crease', pieceId: 'panel', path, fold };

describe('cloth fold', () => {
  it('lays fullness pleats as folds: the fold shows, the pleat goes under, the panel runs on', () => {
    const wide = [
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      { x: 100, y: 120 },
      { x: 0, y: 120 },
    ];
    const lines = (label: string, xs: number[], down = false) =>
      xs.map((x) => ({
        label,
        pts: down
          ? [
              { x, y: 120 },
              { x, y: 0 },
            ]
          : [
              { x, y: 0 },
              { x, y: 120 },
            ],
      }));
    const pose = (label: string, xs: number[], down?: boolean) => {
      const turn = foldCloth(pleatClothFolds('panel', lines(label, xs, down)), wide);
      return (x: number) => turn({ x, y: 60 }).map((v) => Math.round(v * 10) / 10);
    };
    for (const down of [false, true]) {
      // visible fold at 40 facing +x; the cloth to its right comes back 20 mm under it
      const right = pose('pleat:knife-right', [40, 50, 60], down);
      expect(right(40)).toEqual([40, 60, 0]);
      expect(right(30)).toEqual([30, 60, 0]);
      expect(right(80)[0]).toBeCloseTo(60, 0);
      expect(right(80)[2]).toBeLessThan(0);
      expect(right(50)[0]).toBeCloseTo(30, 0);
      // facing -x: the fold is the line at 60, the left panel slides under toward it
      const left = pose('pleat:knife-left', [40, 50, 60], down);
      expect(left(80)).toEqual([80, 60, 0]);
      expect(left(20)[0]).toBeCloseTo(40, 0);
      expect(left(20)[2]).toBeLessThan(0);
      // inverted: both folds meet at the middle on the face, the box lies behind
      const inverted = pose('pleat:inverted', [30, 40, 50, 60, 70], down);
      expect(inverted(30)[0]).toBeCloseTo(inverted(70)[0], 0);
      expect(inverted(50)[2]).toBeLessThan(inverted(30)[2]);
      // box: the same seen from the back, the box on top
      const box = pose('pleat:box', [30, 40, 50, 60, 70], down);
      expect(box(50)[2]).toBeGreaterThan(box(30)[2]);
      expect(box(40)[0]).toBeCloseTo(40, 0);
      expect(box(60)[0]).toBeCloseTo(60, 0);
    }
    expect(
      pleatClothFolds('panel', [...lines('pleat:box', [30, 40]), ...lines('gather', [50])]),
    ).toEqual([]);
  });

  it('extends the axis to the cut and turns both end corners of the selected flap', () => {
    expect(resolveFoldAxis(path, panel)).toMatchObject({
      path: [
        { x: 10, y: 0 },
        { x: 10, y: 120 },
      ],
      smallerSide: 1,
    });
    expect(resolveFoldAxis(path, [...panel].reverse())?.smallerSide).toBe(1);
    const turn = foldCloth([line], panel);
    expect(turn(panel[0]!)).toEqual([10, 0, -10]);
    expect(turn(panel[3]!)).toEqual([10, 120, -10]);
    expect(turn(panel[1]!)).toEqual([100, 0, 0]);
    const outside = foldCloth([{ ...line, fold: { ...fold, toward: 'outside' } }], panel);
    expect(outside(panel[0]!)).toEqual([10, 0, 10]);
    const swap = foldCloth([{ ...line, fold: { ...fold, side: -1 } }], panel);
    expect(swap(panel[1]!)[2]).toBeCloseTo(-90);
  });

  it('rejects a curved axis and a line that crosses a gap in the cut', () => {
    expect(resolveFoldAxis([path[0]!, { x: 12, y: 60 }, path[1]!], panel)).toBeUndefined();
    const uShape = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
      { x: 120, y: 100 },
      { x: 80, y: 100 },
      { x: 80, y: 30 },
      { x: 40, y: 30 },
      { x: 40, y: 100 },
      { x: 0, y: 100 },
    ];
    expect(
      resolveFoldAxis(
        [
          { x: 10, y: 60 },
          { x: 110, y: 60 },
        ],
        uShape,
      ),
    ).toBeUndefined();
    const arm = [
      { x: 10, y: 60 },
      { x: 30, y: 60 },
    ];
    const turn = foldCloth([{ ...line, path: arm }], uShape);
    expect(turn({ x: 15, y: 80 })[2]).toBeCloseTo(-20);
    expect(turn({ x: 95, y: 80 })[2]).toBe(0);
  });

  it('previews both crossing folds continuously through the joint and retains their order', () => {
    const across: ClothFoldLine = {
      ...line,
      id: 'hem',
      path: [
        { x: 15, y: 38 },
        { x: 80, y: 38 },
      ],
      fold: { side: -1, angle: 75, toward: 'inside' },
    };
    const crossed = foldCloth([line, across], panel);
    const swapped = foldCloth([across, line], panel);
    expect(crossed({ x: 4, y: 30 })).not.toEqual(foldCloth([across], panel)({ x: 4, y: 30 }));
    expect(crossed({ x: 4, y: 30 })).not.toEqual(swapped({ x: 4, y: 30 }));
    for (const [a, b] of [
      [
        { x: 10 - 1e-4, y: 30 },
        { x: 10 + 1e-4, y: 30 },
      ],
      [
        { x: 4, y: 38 - 1e-4 },
        { x: 4, y: 38 + 1e-4 },
      ],
    ] as const) {
      const first = crossed(a);
      const second = crossed(b);
      expect(Math.hypot(...first.map((value, i) => value - second[i]!))).toBeLessThan(0.002);
    }
  });

  it('passes the signed angle to native hinges while keeping the initial cloth flat', async () => {
    const { fixture: draft } = await readShirtDraftProject({
      kind: 'draft',
      id: '00000000-0000-0000-0000-000000000033',
      name: 'Cloth fold',
      size: 'M',
    });
    const base = applyWorkspacePattern(draft, {
      removed: [],
      pieces: [{ id: 'panel', name: 'Panel', outline: panel }],
    });
    const piece = base.pieces[0]!;
    const placements = initialFashionCraftPlacements(base);
    const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    const prepare = (toward: ClothFold['toward'], crossing = false, side: ClothFold['side'] = 1) =>
      prepareFashionCraftInput(
        applyShirtDrawnMarks(base, [
          {
            id: line.id,
            pieceId: piece.pieceId,
            mode: 'line',
            guideline: true,
            points: path.map((point) => toPieceFraction(piece, point)),
            clothFold: { ...fold, angle: 120, toward, side },
          },
          ...(crossing
            ? [
                {
                  id: 'hem',
                  pieceId: piece.pieceId,
                  mode: 'line' as const,
                  guideline: true,
                  points: [
                    { x: 20, y: 10 },
                    { x: 70, y: 10 },
                  ].map((point) => toPieceFraction(piece, point)),
                  clothFold: { ...fold, angle: 75, toward: 'outside' as const },
                },
                {
                  id: 'pin',
                  pieceId: piece.pieceId,
                  mode: 'pin' as const,
                  pinScope: 'piece' as const,
                  points: [],
                },
              ]
            : []),
        ]),
        placements,
        body,
      );
    const inside = prepare('inside');
    const outside = prepare('outside');
    const swapped = prepare('inside', false, -1);
    const hinges = inside.options?.fabricFoldCreases ?? [];
    expect(hinges.length).toBeGreaterThan(1);
    expect(inside.vertices).toEqual(outside.vertices);
    for (const [index, { edge, angleDegrees, fixedVertex }] of hinges.entries()) {
      expect(angleDegrees).toBe(120);
      expect(outside.options?.fabricFoldCreases?.[index]).toEqual({
        edge,
        angleDegrees: -angleDegrees,
        fixedVertex,
        foldStep: 0,
      });
      expect(swapped.options?.fabricFoldCreases?.[index]?.fixedVertex).not.toBe(fixedVertex);
      expect(
        inside.triangles.filter((triangle) => edge.every((v) => triangle.includes(v))),
      ).toHaveLength(2);
    }
    const crossed = prepare('inside', true);
    expect(
      new Set(crossed.options?.fabricFoldCreases?.map(({ angleDegrees }) => angleDegrees)),
    ).toEqual(new Set([120, -75]));
    expect(
      new Set(
        crossed.options?.fabricFoldCreases?.map(
          ({ angleDegrees, foldStep }) => angleDegrees + ':' + foldStep,
        ),
      ),
    ).toEqual(new Set(['120:0', '-75:1']));
    expect(crossed.options?.pinnedVertices).toHaveLength(crossed.vertices.length);
  });

  it('starts a fold drawn a few microns beside a corner at that corner, not on a sliver', async () => {
    const { fixture: draft } = await readShirtDraftProject({
      kind: 'draft',
      id: '00000000-0000-0000-0000-000000000038',
      name: 'Fold by a corner',
      size: 'M',
    });
    const outline = [
      { x: 0, y: 0 },
      { x: 40, y: -5 },
      { x: 100, y: 0 },
      { x: 100, y: 120 },
      { x: 0, y: 120 },
    ];
    const base = applyWorkspacePattern(draft, {
      removed: [],
      pieces: [{ id: 'panel', name: 'Panel', outline }],
    });
    const piece = base.pieces[0]!;
    const input = prepareFashionCraftInput(
      applyShirtDrawnMarks(base, [
        {
          id: line.id,
          pieceId: piece.pieceId,
          mode: 'line',
          guideline: true,
          // 0.01 mm right of the corner at (40, -5), as a fold snapped to it and saved rounded
          points: [
            { x: 40.01, y: -5 },
            { x: 40.01, y: 120 },
          ].map((point) => toPieceFraction(piece, point)),
          clothFold: { ...fold, angle: 0 },
        },
      ]),
      initialFashionCraftPlacements(base),
      { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) },
    );
    expect(input.options?.fabricFoldCreases?.length).toBeGreaterThan(1);
    const edgeMm = (a: number, b: number) =>
      1000 *
      Math.hypot(
        input.vertices[a]!.flat[0] - input.vertices[b]!.flat[0],
        input.vertices[a]!.flat[1] - input.vertices[b]!.flat[1],
      );
    const shortest = Math.min(
      ...input.triangles.flatMap(([a, b, c]) => [edgeMm(a, b), edgeMm(b, c), edgeMm(c, a)]),
    );
    // the solver cannot move a vertex held by an edge a thousand times shorter than the mesh step
    expect(shortest).toBeGreaterThan(FOLD_NODE_WELD_MM);
  });
});
