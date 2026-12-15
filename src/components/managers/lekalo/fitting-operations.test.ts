import { beforeAll, describe, expect, it, vi } from 'vitest';
import { pairShirtPatternSeam } from './fashioncraft-pattern-seams';
import * as plies from './sheet-plies';
import * as press from './sheet-press';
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
import { applyShirtDrawnMarks, type PatternMark } from './pattern-marks';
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

it('adds an early iron sample to the upper edge without moving the stitching stations', () => {
  const region = (pieceId: string) => ({ pieceId, kind: 'area' as const, points: box(10, 90) });
  const mark = { id: 'early', upper: region('front'), lower: region('back'), side: 1 as const };
  const make = (refinePressEdges: boolean, early = true) => {
    const source = {
      ...fixture,
      layerPresses: [early ? { ...mark, beforePlay: true as const } : mark],
    };
    const body = { bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12) };
    return prepareFashionCraftInput(source, initialFashionCraftPlacements(source), body, {
      onSewingLine: true,
      refinePressEdges,
    });
  };
  const cuts = vi.spyOn(press, 'pressEdgeCuts');
  try {
    const before = make(false);
    expect(make(true, false)).toEqual(make(false, false));
    expect(cuts).not.toHaveBeenCalled();
    // Isolate mesh insertion from selection of the painted interval.
    cuts.mockReturnValue([]).mockReturnValueOnce([0.5, 0.5]);
    const after = make(true);
    expect(cuts.mock.calls.length).toBeGreaterThan(0);
    expect(cuts.mock.calls.every(([p]) => p.pieceId === mark.upper.pieceId)).toBe(true);
    const [, p, q] = cuts.mock.calls[0]!;
    const mid = [(p.x + q.x) / 2000, (p.y + q.y) / 2000];
    const chart = (m: typeof before, id: string) => {
      const row = m.panels.find((panel) => panel.id === id)!;
      return m.vertices
        .slice(row.vertexStart, row.vertexStart + row.vertexCount)
        .map((v) => v.flat);
    };
    expect(chart(after, 'back')).toEqual(chart(before, 'back'));
    const matches = chart(after, 'front').filter(
      ([x, y]) => Math.abs(x - mid[0]!) < Number.EPSILON && Math.abs(y - mid[1]!) < Number.EPSILON,
    );
    expect(matches).toHaveLength(1);
    const stitches = (m: typeof before) =>
      m.seams.map((s) => s.pairs.map((pair) => pair.map((i) => m.vertices[i]!.flat)));
    expect(stitches(after)).toEqual(stitches(before));
    expect(after.ironPresses).toEqual(before.ironPresses);
  } finally {
    cuts.mockRestore();
  }
});

describe('derived notch stations for fitting', () => {
  function sample() {
    const seam = fixture.seams.find((s) => s.id === 'bottom')!;
    const pattern = pairShirtPatternSeam(fixture, seam, 10);
    if (pattern.status !== 'matched') throw Error(pattern.message);
    return { ...seam, notchPlan: { spacingMm: 10, pattern } };
  }

  it('uses the verified stations only on the matching ordered sewing path', () => {
    const seam = sample();
    const planned = seam.notchPlan.pattern;
    expect(pairShirtPatternSeam(fixture, seam, 10)).toBe(planned);
    expect(pairShirtPatternSeam(fixture, seam, 20)).not.toBe(planned);
    expect(pairShirtPatternSeam(fixture, seam, 10, 'sewing', false)).not.toBe(planned);
    expect(pairShirtPatternSeam(fixture, seam, 10, 'cut')).not.toBe(planned);
    const foldPly = { ...planned };
    expect(pairShirtPatternSeam(fixture, { ...seam, foldPly }, 10)).toBe(foldPly);
  });

  it('keeps new station assignments with the same seam count without modifying the draft', () => {
    const input = {
      ...fixture,
      sheetLayers: { lineByPiece: new Map(), fabrics: new Map(), fusing: [] },
    };
    const seam = sample();
    const active = input.seams.map((s) => (s.id === seam.id ? seam : s));
    const stitches = vi.spyOn(plies, 'sheetStitches');
    try {
      stitches.mockReturnValueOnce([...input.seams]).mockReturnValueOnce(active);
      expect(fittingAssembly(input, new Set())).toBe(input);
      const fit = fittingAssembly(input, new Set());
      expect(fit.seams).toHaveLength(input.seams.length);
      expect(fit.seams.find((s) => s.id === seam.id)).toBe(seam);
      expect(input.seams.find((s) => s.id === seam.id)?.notchPlan).toBeUndefined();
    } finally {
      stitches.mockRestore();
    }
  });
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
  it('omits linked operations with either missing piece and restores both on inclusion', () => {
    const area = (pieceId: string, a: number, b: number) => ({
      pieceId,
      kind: 'area' as const,
      points: box(a, b),
    });
    const base = { pieceId: 'front', mode: 'line' as const, guideline: true, points: [] };
    const operations: PatternMark[] = [
      {
        ...base,
        id: 'pair',
        iron: { upper: area('front', 0, 1), lower: area('back', 0, 1), side: 1 },
      },
      {
        ...base,
        id: 'single',
        iron: { upper: area('front', 0, 0.4), lower: area('front', 0.6, 1), side: -1 },
      },
      {
        ...base,
        id: 'turn',
        points: box(0, 1).slice(0, 2),
        clothFold: {
          beforeSewing: true,
          preFold: true,
          angle: 180,
          side: 1,
          toward: 'outside',
          innerLayer: { pieceId: 'back', points: box(0, 1).slice(0, 2) },
        },
      },
      { ...base, id: 'mesh', pieceId: 'back', meshMm: 5 },
      { ...base, id: 'hold', pieceId: 'back', hold: { frozen: true } },
    ];
    const expected = fittingAssembly(applyShirtDrawnMarks(fixture, operations), new Set());
    for (const pieceId of ['front', 'back']) {
      const project = applyShirtDrawnMarks(fixture, [
        ...operations,
        { ...base, id: 'skip', pieceId, skipFitting: true },
      ]);
      const omitted = fittingAssembly(project, new Set());
      expect(omitted.authoredPatternMarks?.map((m) => m.id)).toEqual(
        pieceId === 'front' ? ['mesh', 'hold'] : ['single'],
      );
      expect(omitted.layerPresses?.map((p) => p.id)).toEqual(pieceId === 'front' ? [] : ['single']);
      expect(omitted.pieceHolds?.back?.frozen).toBe(pieceId === 'front' ? true : undefined);
      expect(omitted.meshByPiece?.get('back')).toBe(pieceId === 'front' ? 5 : undefined);
      const restored = applyShirtDrawnMarks(
        project,
        project.authoredPatternMarks!.filter((m) => !m.skipFitting),
      );
      const fit = fittingAssembly(restored, new Set());
      expect(fit.authoredPatternMarks).toEqual(operations);
      expect(fit.layerPresses).toEqual(expected.layerPresses);
      expect(fit.seams).toEqual(expected.seams);
      expect(fit.pieceHolds).toEqual(expected.pieceHolds);
      expect(fit.meshByPiece).toEqual(expected.meshByPiece);
    }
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
    for (const counts of [[23, 22, 22], [67], [...Array(33).fill(2), 3]]) {
      const many = counts.map((stations, i) => ({ ...guide, id: 'line-' + i, stations }));
      const prepared = prepareFashionCraftLayerTacks({ ...design, layerGuides: many }, earlier);
      const total = counts.reduce((sum, n) => sum + n, 0);
      expect(prepared).toHaveLength(total);
      expect(new Set(prepared.map((t) => t.id)).size).toBe(total);
      expect(prepared.at(-1)?.afterOperation).toBe(10);
    }
    expect(
      prepareFashionCraftLayerTacks(design, earlier).map(({ afterOperation }) => afterOperation),
    ).toEqual([10, 10, 10]);
    expect(
      prepareFashionCraftLayerTacks(design, { ...physical, seams: [] }).every(
        ({ afterOperation }) => afterOperation === undefined,
      ),
    ).toBe(true);
  });
});
