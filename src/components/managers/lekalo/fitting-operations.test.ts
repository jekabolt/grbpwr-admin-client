import { beforeAll, describe, expect, it } from 'vitest';
import { PURPOSE } from 'lib/pattern-import/fabrics/scope';
import { readShirtDraftProject } from './draft-project';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import { prepareFashionCraftLayerTacks } from './fashioncraft-layers';
import {
  effectiveSkippedSeams,
  fittingAssembly,
  fittingOperationGroup,
} from './fitting-operations';
import type { ShirtFixture } from './fixture';
import { applyShirtCustomSeams } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';
import { defaultZipper, type Zipper } from './zipper';

const box = (low: number, high: number) => [
  { x: low, y: low },
  { x: high, y: low },
  { x: high, y: high },
  { x: low, y: high },
];
const side = (pieceId: string, a: number, b: number) => ({
  pieceId,
  from: pieceId + ':cut:' + a,
  to: pieceId + ':cut:' + b,
});
let fixture: ShirtFixture;
beforeAll(async () => {
  const draft = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000075',
    name: 'Fitting assembly',
    size: 'M',
  });
  const panels = applyWorkspacePattern(draft.fixture, {
    removed: [],
    pieces: ['front', 'back'].map((id) => ({
      id,
      name: id,
      outline: box(0, 100),
      sewing: box(10, 90),
    })),
  });
  fixture = applyShirtCustomSeams(panels, [
    {
      id: 'bottom',
      name: 'Bottom',
      direction: 'same',
      stitchOn: 'sewing',
      a: side('front', 0, 1),
      b: side('back', 0, 1),
      allowancePress: 'open',
    },
    {
      id: 'right',
      name: 'Right',
      direction: 'same',
      stitchOn: 'sewing',
      a: side('front', 1, 2),
      b: side('back', 1, 2),
    },
  ]);
});

describe('temporarily skipped fitting operations', () => {
  it('omits only elastic attached to the skipped seam and preserves the project', () => {
    const linked = (seamKey: string) => ({
      type: 'seam' as const,
      seamKey,
      trimStartMm: 0,
      trimEndMm: 0,
    });
    const targets = [
      linked('bottom'),
      linked('right'),
      { type: 'line' as const, markId: 'bottom', inward: 1 as const },
      { type: 'edge' as const, from: 'bottom', to: 'right' },
    ];
    const source: ShirtFixture = {
      ...fixture,
      authoredElastic: targets.map((target, i) => ({
        operation: {
          id: String(i),
          pieceId: 'front',
          kind: 'elastic',
          target,
          ratio: 1.5,
          rows: 1,
          spacingMm: 10,
          widthMm: 10,
        },
        rows: [
          [
            { x: 10, y: 10 },
            { x: 90, y: 10 },
          ],
        ],
        cutLengthMm: 80 / 1.5,
      })),
    };
    const fit = fittingAssembly(source, new Set(['bottom']));
    expect(fit.authoredElastic?.map((p) => p.operation.target)).toEqual(targets.slice(1));
    expect(
      fittingAssembly(source, new Set()).authoredElastic?.map((p) => p.operation.target),
    ).toEqual(targets);
  });
  it('skips a piece for the fit, retaining its pattern and settings for re-inclusion', () => {
    const source: ShirtFixture = {
      ...fixture,
      meshByPiece: new Map([['back', 3]]),
      pieceHolds: { back: { frozen: true } },
      authoredPatternMarks: [
        {
          pieceId: 'back',
          id: 'hide',
          skipFitting: true,
          mode: 'line',
          guideline: true,
          points: [],
        },
      ],
    };
    const fit = fittingAssembly(source, new Set());
    expect(fit.pieces.map((p) => p.pieceId)).toEqual(['front']);
    expect(fit.meshByPiece?.size).toBe(0);
    expect(fit.pieceHolds?.back).toBeUndefined();
    expect(fit.seams).toHaveLength(0);
    const again = fittingAssembly({ ...source, authoredPatternMarks: [] }, new Set());
    expect(again.seams).toHaveLength(2);
    expect(again.pieceHolds?.back?.frozen).toBe(true);
    expect(again.meshByPiece?.get('back')).toBe(3);
    const last = fittingAssembly(
      { ...source, patternSlots: new Map([['front', PURPOSE.interfacing]]) },
      new Set(),
    );
    expect(last.pieces.map((p) => p.pieceId)).toEqual(['back']);
  });
  it('does not send an interfacing panel or contacts to the solver after a layer change', () => {
    const area = (pieceId: string) => ({ pieceId, kind: 'area' as const, points: box(0, 1) });
    const source: ShirtFixture = {
      ...fixture,
      layerByPiece: new Map([
        ['front', 2],
        ['back', 3],
      ]),
      patternSlots: new Map([['back', PURPOSE.interfacing]]),
      layerPresses: [{ id: 'ironed', upper: area('front'), lower: area('back'), side: 1 }],
    };
    const result = fittingAssembly(source, new Set());
    expect(result.pieces.map((p) => p.pieceId)).toEqual(['front']);
    expect(result.seams).toHaveLength(0);
    expect(result.layerByPiece).toEqual(new Map([['front', 2]]));
    expect(result.layerPresses).toHaveLength(0);
    expect(source.layerPresses).toHaveLength(1);
    expect(source.pieces).toHaveLength(2);
  });

  it('leaves both cloth panels and restores the exact same constraint and assembly number', () => {
    const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    const prepare = (source: ShirtFixture) =>
      prepareFashionCraftInput(source, initialFashionCraftPlacements(fixture), body);
    const complete = prepare(fixture);
    expect(complete.seams.map(({ operation }) => operation)).toEqual([10, 20]);
    expect(complete.options?.fabricFoldCreases?.length).toBeGreaterThan(0);
    const skipped = fittingAssembly(fixture, effectiveSkippedSeams(fixture.seams, ['bottom']));
    const fitting = prepare(skipped);
    expect(fitting.seams.map(({ operation }) => operation)).toEqual([20]);
    expect(fitting.panels.map(({ id }) => id)).toEqual(complete.panels.map(({ id }) => id));
    expect(fitting.options?.fabricFoldCreases).toBeUndefined();
    expect(prepare(fittingAssembly(fixture, new Set()))).toEqual(complete);
    expect(fixture.seams[0]).toMatchObject({ operationNumber: 10, allowancePress: 'open' });
  });

  it('handles a connected zipper as one fitting constraint and resolves later guide timing', () => {
    const zipper: Zipper = {
      group: 'shared',
      settings: defaultZipper,
      start: 0,
      end: 1,
      opening: 0,
      bottomOpening: 0,
      upperStop: 0,
      lowerStop: 1,
      reverse: false,
      stockMm: 200,
    };
    const withZip = fixture.seams.map((operation) => ({ ...operation, zipper }));
    expect(fittingOperationGroup(withZip, withZip[0]!)).toEqual(withZip);
    expect([...effectiveSkippedSeams(withZip, ['right', 'missing'])]).toEqual(['bottom', 'right']);
    const guide = {
      id: 'guide',
      name: 'Layer assembly',
      stations: 3,
      afterSeamId: 'right',
      a: { pieceId: 'front', points: box(0.1, 0.9) },
      b: { pieceId: 'back', points: box(0.1, 0.9) },
    };
    const design = { ...fixture, layerGuides: [guide] };
    expect(fittingAssembly(design, new Set(['right'])).layerGuides?.[0]?.afterSeamId).toBe(
      'bottom',
    );
    expect(
      fittingAssembly(design, new Set(['bottom', 'right'])).layerGuides?.[0]?.afterSeamId,
    ).toBeUndefined();
    expect(design.layerGuides[0]?.afterSeamId).toBe('right');

    const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    const physical = prepareFashionCraftInput(
      fixture,
      initialFashionCraftPlacements(fixture),
      body,
    );
    const earlier = { ...physical, seams: physical.seams.slice(0, 1) };
    expect(
      prepareFashionCraftLayerTacks(design, earlier, 64).map(
        ({ afterOperation }) => afterOperation,
      ),
    ).toEqual([10, 10, 10]);
    expect(
      prepareFashionCraftLayerTacks(design, { ...physical, seams: [] }, 64).every(
        ({ afterOperation }) => afterOperation === undefined,
      ),
    ).toBe(true);
  });
});
