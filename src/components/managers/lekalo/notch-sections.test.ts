import { beforeAll, describe, expect, it } from 'vitest';
import { readShirtDraftProject } from './draft-project';
import { pairShirtPatternSeam, savedShirtPatternSeam } from './fashioncraft-pattern-seams';
import type { ShirtFixture } from './fixture';
import { sectionAround, sewingSectionStops, validateNotchSection } from './notch-sections';
import { applyShirtDrawnMarks, markPath, type PatternMark } from './pattern-marks';
import { applyShirtCustomSeams, resolveSide, seamSpansOverlap } from './sewing';
import { applyShirtPieceEdits } from './piece-edits';
import { shirtExportChecks } from './export-readiness';
import { applyWorkspacePattern } from './workspace-pieces';

let fixture: ShirtFixture;
let notch: PatternMark;
beforeAll(async () => {
  const { fixture: draft } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000035',
    name: 'Notch spans',
    size: 'M',
  });
  const outline = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10.4, y: 0 },
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
  ];
  const base = applyWorkspacePattern(draft, {
    removed: [],
    pieces: [{ id: 'panel', name: 'Panel', outline }],
  });
  notch = {
    id: 'one',
    pieceId: 'panel',
    mode: 'notch',
    edges: ['panel:cut:1', 'panel:cut:2'],
    edgeFraction: 0.5,
    points: [],
  };
  fixture = applyShirtDrawnMarks(base, [notch]);
});

describe('sewing sections', () => {
  it('uses a notch on a sub-millimetre sampled segment as a boundary without adding vertices', () => {
    expect(markPath(fixture, notch)[0]).toEqual({ x: 10.2, y: 0 });
    const piece = fixture.pieces[0]!;
    const stops = sewingSectionStops(fixture, piece);
    expect(stops.map(({ position }) => Number(position.toFixed(7)))).toEqual([0, 1.5, 3, 4, 5]);
    const first = sectionAround(stops, 5 / piece.total)!;
    const second = sectionAround(stops, 30 / piece.total)!;
    expect(first.after).toBe(second.before);
    expect(first.after.notch).toBe(true);
    expect(piece.contours[0].vertices).toHaveLength(6);
    expect(sectionAround(stops, 0.95)).toMatchObject({
      wraps: true,
      before: { position: 5 },
      after: { position: 0 },
    });
  });

  it('rejects a notch section that collapses when projected onto the sewing line', () => {
    const outline = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];
    const sewing = [{ x: 10, y: 10 }, { x: 90, y: 10 }, { x: 90, y: 90 }, { x: 10, y: 90 }];
    const withAllowance = applyWorkspacePattern(fixture, {
      removed: [], pieces: [{ id: 'allowance', name: 'Allowance', outline, sewing }],
    });
    const section = { pieceId: 'allowance', from: 'allowance:cut:0', to: 'allowance:cut:1', trim: [0, 0.95] as const };
    expect(resolveSide(withAllowance, section).lengthMm).toBeCloseTo(5);
    expect(() => validateNotchSection(withAllowance, section)).toThrow('too short on the sewing line');
    expect(() => validateNotchSection(withAllowance, { ...section, trim: [0.2, 0.5] })).not.toThrow();
    const inner = resolveSide(withAllowance, { ...section, trim: [0.2, 0.5] });
    const imported = { ...withAllowance, pieceFeatures: new Map() };
    const stored = savedShirtPatternSeam(imported, {
      id: 'imported', name: 'Imported section', operationNumber: 10, direction: 'same',
      sideA: inner, sideB: inner, stitchOn: 'sewing', notchSections: true,
    }, 'sewing');
    expect(stored.a.spans[0]!.sewingContour).toEqual(sewing);
  });

  it('can sew a notch endpoint to a corner without requiring a second notch at that endpoint', () => {
    const outline = [{ x: 200, y: 0 }, { x: 250, y: 0 }, { x: 250, y: 100 }, { x: 200, y: 100 }];
    const twoPieces = applyWorkspacePattern(fixture, {
      removed: [], pieces: [{ id: 'plain', name: 'Plain', outline }],
    });
    const nearCorner: PatternMark = {
      ...notch, id: 'near-corner', pieceId: 'plain', edges: ['plain:cut:0', 'plain:cut:1'], edgeFraction: 0.01,
    };
    const marked = applyShirtDrawnMarks(twoPieces, [notch, nearCorner]);
    const joined = applyShirtCustomSeams(marked, [{
      id: 'section', name: 'Notch section', direction: 'reversed', stitchOn: 'sewing', notchSections: true,
      a: { pieceId: 'panel', from: 'panel:cut:0', to: 'panel:cut:2', trim: [0, 0.5] },
      b: { pieceId: 'plain', from: 'plain:cut:0', to: 'plain:cut:1' },
    }]);
    const seam = joined.seams[0]!;
    expect(pairShirtPatternSeam(joined, seam, 14).status).toBe('matched');
    expect(pairShirtPatternSeam(joined, { ...seam, notchSections: undefined }, 14).status).toBe('ambiguous');
    const withInterior = applyShirtDrawnMarks(twoPieces, [notch, { ...nearCorner, edgeFraction: 0.025 }]);
    expect(pairShirtPatternSeam(withInterior, seam, 14)).toMatchObject({ status: 'ambiguous', code: 'notch-count' });
  });

  it('keeps 30 mm from either end of a subdivided cut edge when the piece is widened', () => {
    const fixed: PatternMark = {
      ...notch,
      id: 'fixed',
      edges: ['panel:cut:0', 'panel:cut:3'],
      edgeFraction: 0.3,
      notchDistance: { from: 'start', mm: 30 },
    };
    const fromEnd: PatternMark = { ...fixed, id: 'from-end', notchDistance: { from: 'end', mm: 30 } };
    expect(markPath(fixture, fixed)[0]).toEqual({ x: 30, y: 0 });
    expect(markPath(fixture, fromEnd)[0]).toEqual({ x: 70, y: 0 });

    const current = applyShirtPieceEdits(fixture, {
      panel: { name: 'Panel', heightMm: 100, moves: [], widthMm: 140 },
    });
    const applied = applyShirtDrawnMarks(current, [fixed, fromEnd]);
    const edge = current.pieces[0]!.contours[0].vertices;
    expect(markPath(applied, fixed)[0]?.x).toBeCloseTo(edge[0]!.pointMm.x + 30);
    expect(markPath(applied, fromEnd)[0]?.x).toBeCloseTo(edge[3]!.pointMm.x - 30);
    const features = [...applied.pieceFeatures.values()][0]!;
    expect(features.notches.find(({ markId }) => markId === fixed.id)?.at).toEqual(markPath(applied, fixed)[0]);
    expect(features.notches.find(({ markId }) => markId === fromEnd.id)?.at).toEqual(markPath(applied, fromEnd)[0]);
  });

  it('surfaces a too-short edge or a missing reference instead of exporting a shifted notch', () => {
    const fixed: PatternMark = {
      ...notch,
      id: 'fixed',
      edges: ['panel:cut:0', 'panel:cut:3'],
      notchDistance: { from: 'start', mm: 30 },
    };
    const missing: PatternMark = { ...fixed, id: 'missing', edges: ['panel:cut:0', 'deleted'] };
    const current = applyShirtPieceEdits(fixture, {
      panel: { name: 'Panel', heightMm: 100, moves: [], widthMm: 20 },
    });
    const applied = applyShirtDrawnMarks(current, [fixed, missing]);
    expect(markPath(applied, fixed)).toEqual([]);
    expect(markPath(applied, missing)).toEqual([]);
    const inputs = {
      fixture: applied, source: { bytes: new ArrayBuffer(1), fileName: 'draft.dxf' },
      project: { placements: [], patternMarks: [fixed, missing] }, canCapture: true, hasSewing: false,
      sections: [], patternArtwork: false, patternMeasurements: false,
    } as const;
    expect(shirtExportChecks('pattern-dxf', inputs)).toEqual(expect.arrayContaining(
      [fixed, missing].map(({ id }) => expect.objectContaining({
        id: 'notch:' + id, state: 'required', target: { kind: 'notch', id, pieceId: 'panel' },
      })),
    ));
    expect(shirtExportChecks('project', inputs).some(({ id }) => id.startsWith('notch:'))).toBe(false);
  });

  it('adjacent fractional stitch spans meet at the notch without overlapping', () => {
    const left = resolveSide(fixture, {
      pieceId: 'panel',
      from: 'panel:cut:0',
      to: 'panel:cut:2',
      trim: [0, 0.5],
    });
    const right = resolveSide(fixture, {
      pieceId: 'panel',
      from: 'panel:cut:1',
      to: 'panel:cut:3',
      trim: [0.5, 0],
    });
    expect(left.samples.at(-1)).toEqual({ x: 10.2, y: 0 });
    expect(right.samples[0]).toEqual(left.samples.at(-1));
    expect(seamSpansOverlap(left, right)).toBe(false);
    expect(left.lengthMm + right.lengthMm).toBeCloseTo(100, 8);
  });
});
