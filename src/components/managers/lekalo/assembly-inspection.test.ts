import { describe, expect, it } from 'vitest';
import { assemblyInspections, inspectAssembly } from './assembly-inspection';
import { readShirtDraftProject } from './draft-project';
import { applyShirtPieceEdits } from './piece-edits';
import { indexPomSurface } from './pom-surface';
import { applyShirtCustomSeams, shirtGeneratedCut } from './sewing';
import type { ShirtClothFrame } from './simulation';
import { applyWorkspacePattern } from './workspace-pieces';

const outline = [
  { x: 0, y: 0 },
  { x: 140, y: 0 },
  { x: 140, y: 90 },
  { x: 0, y: 90 },
];

describe('inspection of actual fitted layers', () => {
  it('uses the cut outline and fitted depth to identify allowances and the nearest layer', async () => {
    const { fixture: draft } = await readShirtDraftProject({
      kind: 'draft',
      id: '00000000-0000-0000-0000-000000000075',
      name: 'Inspection',
      size: 'M',
    });
    const base = applyWorkspacePattern(draft, {
      removed: [],
      pieces: [
        { id: 'shell', name: 'Shell', outline },
        { id: 'facing', name: 'Facing', outline },
      ],
    });
    const edited = applyShirtPieceEdits(base, {
      shell: { name: 'Shell', widthMm: 140, heightMm: 90, moves: [], allowanceMm: 10 },
      facing: { name: 'Facing', widthMm: 140, heightMm: 90, moves: [], allowanceMm: 10 },
    });
    const fixture = applyShirtCustomSeams(edited, [
      {
        id: 'facing-join',
        name: 'Facing join',
        direction: 'same',
        stitchOn: 'sewing',
        a: { pieceId: 'shell', from: 'shell:cut:0', to: 'shell:cut:1' },
        b: { pieceId: 'facing', from: 'facing:cut:0', to: 'facing:cut:1' },
      },
    ]);
    const seam = fixture.seams[0]!;
    const cuts = new Map(
      fixture.pieces.map(({ pieceId }) => [pieceId, shirtGeneratedCut(fixture, pieceId)!]),
    );
    const layers = assemblyInspections(fixture, [], seam)[0]!;
    expect(layers.layers.map(({ pieceId }) => pieceId)).toEqual(['shell', 'facing']);
    const sheet = [
      [-10, -10],
      [150, -10],
      [150, 100],
      [-10, -10],
      [150, 100],
      [-10, 100],
    ];
    const frame: ShirtClothFrame = {
      frameNumber: 8,
      maximumSeamGapMm: 0,
      isCurrent: () => true,
      patternPositionsMm: Float32Array.from([...sheet.flat(), ...sheet.flat()]),
      positionsM: Float32Array.from(
        [0.12, 0.11].flatMap((depth) => sheet.flatMap(([x, y]) => [x! * 0.001, y! * 0.001, depth])),
      ),
      ranges: [
        { triangleOffset: 0, triangleCount: 2, patternPieceId: 'shell', color: 0xffffff },
        { triangleOffset: 2, triangleCount: 2, patternPieceId: 'facing', color: 0xffffff },
      ],
      seamPairsForOperation: () => new Float32Array(),
    };
    const locate = indexPomSurface(frame.patternPositionsMm!, frame.ranges);
    const fit = inspectAssembly(
      { ...layers, insideHint: [0, 0, -1] },
      fixture,
      frame,
      cuts,
      locate,
    )!;
    expect(fit.depths).toMatchObject({ ids: ['facing', 'shell'], coincident: false });
    expect(fit.widths.get('shell')).toEqual([10, 10]);
    expect(fit.widths.get('facing')).toEqual([10, 10]);
    expect(fit.lines.some(({ allowance }) => allowance)).toBe(true);
    expect(fit.camera.direction[2]).toBeCloseTo(-1);
    const turned: ShirtClothFrame = {
      ...frame,
      positionsM: frame.positionsM.map((value, i) => (i % 3 === 1 ? value : -value)),
    };
    expect(inspectAssembly(layers, fixture, turned, cuts, locate)?.camera.direction[2]).toBeCloseTo(
      1,
    );
    expect(
      inspectAssembly(layers, fixture, { ...frame, positionsM: new Float32Array() }, cuts, locate),
    ).toBeUndefined();
    const cutSeam = { ...seam, stitchOn: 'cut' as const };
    const exact: ShirtClothFrame = {
      ...frame,
      seamPairsForOperation: () =>
        Float32Array.from([
          -0.01, -0.01, 0.12, -0.01, -0.01, 0.11, 0.15, -0.01, 0.12, 0.15, -0.01, 0.11,
        ]),
    };
    const cutFit = inspectAssembly({ ...layers, seams: [cutSeam] }, fixture, exact, cuts, locate)!;
    expect(cutFit.widths.get('shell')).toEqual([0, 0]);
    expect(cutFit.widths.get('facing')).toEqual([0, 0]);
    expect(cutFit.lines.filter(({ allowance }) => !allowance)).toHaveLength(2);
    const cutFallback = inspectAssembly(
      { ...layers, seams: [cutSeam] },
      fixture,
      frame,
      cuts,
      locate,
    )!;
    expect(cutFallback.widths.get('shell')).toEqual([0, 0]);
    expect(
      cutFallback.lines.some(
        ({ a, b }) => Math.abs(a[1] + 0.01) < 1e-6 && Math.abs(b[1] + 0.01) < 1e-6,
      ),
    ).toBe(true);
    expect(cutFallback.lines.some(({ allowance }) => allowance)).toBe(false);
    expect(
      inspectAssembly(layers, fixture, { ...frame, ranges: [] }, cuts, locate),
    ).toBeUndefined();
  });
});
