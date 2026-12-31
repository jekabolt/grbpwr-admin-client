import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { closestOnPolyline, signedArea } from 'lib/pattern-import/write/geom';
import { readShirtDraftProject } from './draft-project';
import { makeShirtPatternDxf } from './export-pattern';
import { makeShirtProjectDownload, parseShirtProject } from './export-project';
import { initialFashionCraftPlacements, prepareFashionCraftInput } from './fashioncraft-input';
import type { ShirtPoint } from './fixture';
import { applyShirtPieceEdits } from './piece-edits';
import { applyShirtDrawnMarks, markPath, notchCutSpan, type PatternMark } from './pattern-marks';
import { assertPatternLayers, LayerError } from './outline-quality';
import { allowanceJoinPoints, allowanceLayout, moveAllowanceNotch, projectAllowance, type AllowanceProfile } from './seam-allowance';
import { applyShirtCustomSeams, shirtConstructionFeatures, shirtSeamCheckGeometry } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';

function rectangle(x: number, y: number, width: number, height: number) {
  return [
    { x, y }, { x: x + width, y },
    { x: x + width, y: y + height }, { x, y: y + height },
  ];
}
const stations = (points: readonly ShirtPoint[]) => points.map((pointMm, i) => ({ vertexId: 'v' + i, pointMm }));

describe('seam allowance profiles', () => {
  it.each([-0.001, 0.001])('keeps a width step at its station on a shallow turn %f', (turn) => {
    const a = { x: 100, y: 0 };
    const previous = { id: 'a', a: { x: 0, y: 0 }, unit: { x: 1, y: 0 }, width: 10,
      offset: { x: 0, y: -10 }, end: { x: 100, y: -10 } };
    const current = { id: 'b', a, unit: { x: 1, y: turn }, width: 20,
      offset: { x: 100 + turn * 20, y: -20 }, end: { x: 200, y: -20 + turn * 100 } };
    expect(allowanceJoinPoints({ a, previous, current, hand: 1, mitre: { x: 100 + 10 / turn, y: -10 }, turn }))
      .toEqual([previous.end, current.offset]);
  });

  it('marks a crossing inside a concave cut and allows coincident fold edges', () => {
    const cut = [...rectangle(0, 0, 100, 100).slice(0, 3), { x: 60, y: 100 }, { x: 60, y: 70 },
      { x: 40, y: 70 }, { x: 40, y: 100 }, { x: 0, y: 100 }];
    expect(() => assertPatternLayers(cut, rectangle(0, 0, 95, 69))).not.toThrow();
    for (const ring of [rectangle(5, 5, 90, 90), [{ x: 0, y: 0 }, { x: 50, y: 50 },
      { x: 50, y: 0 }, { x: 0, y: 50 }]]) {
      let issue: unknown;
      try { assertPatternLayers(cut, ring); } catch (e) { issue = e; }
      expect(issue).toBeInstanceOf(LayerError);
      expect((issue as LayerError).paths.some((p) => p.length === 1)).toBe(true);
    }
  });

  it('preserves the material station and both ends of a reversed notch or refuses a missing cut', () => {
    const sewing = rectangle(0, 0, 100, 150);
    const notch = {
      kind: 'notch' as const, origin: 'operator' as const, ranges: [], confidence: 1, depthMm: 5,
      at: { x: 110, y: 65 }, seg: [{ x: 106, y: 62 }, { x: 110, y: 65 }] as [ShirtPoint, ShirtPoint],
    };
    const old = rectangle(-10, -10, 120, 170);
    const changed = moveAllowanceNotch(notch, old, sewing, rectangle(-8, -8, 116, 166));
    expect(changed.seamSourceAt).toEqual({ x: 100, y: 65 });
    expect(changed.seg).toEqual([{ x: 104, y: 62 }, { x: 108, y: 65 }]);
    expect(changed.depthMm).toBe(5);
    expect(() => moveAllowanceNotch(notch, old, sewing, rectangle(-3, 0, 90, 80))).toThrow('notch');
  });
  it('respects a zero fold edge, an independent west-to-east width, and the original stitch contour', () => {
    const sewing = rectangle(0, 0, 100, 150);
    const vertices = stations(sewing);
    const fold = { a: sewing[0]!, b: sewing[3]! };
    expect(allowanceLayout(vertices, fold).edges.map(({ onFold }) => onFold)).toEqual([false, false, false, true]);
    const profile: AllowanceProfile = { defaultMm: 10, edges: [{ from: 'v1', to: 'v2', mm: 18 }], corners: [] };
    const result = projectAllowance(vertices, profile, fold);
    expect(result.sewing).toEqual(sewing);
    expect(Math.min(...result.cut.map(({ x }) => x))).toBeCloseTo(0, 5);
    expect(Math.max(...result.cut.map(({ x }) => x))).toBeCloseTo(118, 5);
    expect(closestOnPolyline({ x: 0, y: 75 }, result.cut, true).d).toBeLessThan(1e-5);
  });

  it('writes distinct corner cuts without changing stitch length or depth of an authored notch', () => {
    const sewing = rectangle(0, 0, 100, 150);
    const vertices = stations(sewing);
    const cuts = (['mitre', 'square', 'clip', 'round'] as const).map((kind) =>
      projectAllowance(vertices, { defaultMm: 10, edges: [], corners: [{ at: 'v1', kind }] }));
    const areas = cuts.map(({ cut }) => Math.abs(signedArea(cut)));
    expect(areas[0]).toBeGreaterThan(areas[1]!);
    expect(areas[0]).toBeGreaterThan(areas[3]!);
    expect(areas[1]).toBeGreaterThan(areas[2]!);
    expect(areas[3]).toBeGreaterThan(areas[2]!);
    const notch = {
      kind: 'notch' as const, origin: 'operator' as const, ranges: [], confidence: 1, depthMm: 3,
      at: { x: 100, y: 65 }, seg: [{ x: 100, y: 65 }, { x: 97, y: 65 }] as [ShirtPoint, ShirtPoint],
      authoredGroup: { groupId: 'front', shape: 'double' as const, index: 0 },
    };
    const moved = moveAllowanceNotch(notch, sewing, sewing, cuts[2]!.cut);
    expect(moved.at).toEqual({ x: 110, y: 65 });
    expect(moved.seg[1]).toEqual({ x: 107, y: 65 });
    expect(moved.seamSourceAt).toEqual(notch.at);
    expect(moved.authoredGroup).toEqual(notch.authoredGroup);
    const internal = { ...notch, at: { x: 50, y: 65 } };
    expect(moveAllowanceNotch(internal, sewing, sewing, cuts[2]!.cut)).toBe(internal);
  });

  it('keeps a fixed notch 30 mm from either corner after rebuilding the actual cut', async () => {
    const { fixture: draft } = await readShirtDraftProject({
      kind: 'draft', id: '00000000-0000-0000-0000-000000000033', name: 'Fixed notches', size: 'M',
    });
    const outline = rectangle(0, 0, 100, 150);
    const sewing = rectangle(10, 10, 80, 130);
    const base = applyWorkspacePattern(draft, {
      removed: [], pieces: [{ id: 'front', name: 'Front', outline, sewing }],
    });
    const edges = ['front:cut:0', 'front:cut:1'] as const;
    const marks: PatternMark[] = (['start', 'end'] as const).map((from) => ({
      id: from, pieceId: 'front', mode: 'notch', edges, points: [], notchDistance: { from, mm: 30 },
    }));
    const [, right, top] = base.tableProjection.pieces[0]!.contours
      .find(({ role }) => role === 'sewing-boundary')!.vertices;
    const variants = [
      ...[0, 5, 10, 20, 30].map((width) => ({
        properties: { allowanceProfile: { defaultMm: width, corners: [], edges: [] } },
        from: { x: 10 - width, y: 10 - width }, to: { x: 90 + width, y: 10 - width },
      })),
      { properties: { allowanceMm: 20 }, from: { x: -10, y: -10 }, to: { x: 110, y: -10 } },
      {
        properties: { allowanceProfile: { defaultMm: 10, corners: [],
          edges: [{ from: right!.vertexId, to: top!.vertexId, mm: 18 }] } },
        from: { x: 0, y: 0 }, to: { x: 108, y: 0 },
      },
      {
        properties: { allowanceProfile: { defaultMm: 10,
          corners: [{ at: right!.vertexId, kind: 'clip' as const }], edges: [] } },
        from: { x: 0, y: 0 }, to: { x: 90, y: 0 },
      },
    ];
    for (const { properties, from, to } of variants) {
      const fixture = applyShirtDrawnMarks(applyShirtPieceEdits(base, {
        front: { name: 'Front', widthMm: 100, heightMm: 150, moves: [], ...properties },
      }), marks);
      const features = shirtConstructionFeatures(fixture, 'front')!;
      const shown = notchCutSpan(fixture, fixture.pieces[0]!, edges)!;
      expect(shown[0]).toEqual(from);
      expect(shown.at(-1)).toEqual(to);
      for (const [index, mark] of marks.entries()) {
        const x = index ? to.x - 30 : from.x + 30;
        const cut = { x, y: from.y };
        expect(markPath(fixture, mark)[0]?.x).toBeCloseTo(x, 8);
        const notch = features.notches.find(({ markId }) => markId === mark.id)!;
        expect(notch.at.x).toBeCloseTo(cut.x, 8);
        expect(notch.at.y).toBeCloseTo(cut.y, 8);
        expect(notch.seamSourceAt?.x).toBeCloseTo(x, 8);
        expect(notch.seamSourceAt?.y).toBeCloseTo(10, 8);
      }
    }
  });

  it('round-trips zero defaults in the project archive and keeps a default sewing operation on the inner contour', async () => {
    const { fixture: draft, source } = await readShirtDraftProject({
      kind: 'draft', id: '00000000-0000-0000-0000-000000000001', name: 'Allowance regression', size: 'M',
    });
    const outline = rectangle(0, 0, 100, 150);
    const sewing = rectangle(10, 10, 80, 130);
    const geometry = { removed: [], pieces: ['front', 'back'].map((id) => ({ id, name: id, outline, sewing })) };
    const base = applyWorkspacePattern(draft, geometry);
    const table = base.tableProjection.pieces.find(({ pieceId }) => pieceId === 'front')!;
    const stations = table.contours.find(({ role }) => role === 'sewing-boundary')!.vertices;
    const profile: AllowanceProfile = { defaultMm: 0, edges: [
      { from: stations[0]!.vertexId, to: stations[1]!.vertexId, mm: 7 },
    ], corners: [] };
    const edits = { front: { name: 'front', widthMm: 100, heightMm: 150, moves: [], allowanceProfile: profile } };
    const custom = [{
      id: 'side', name: 'Side seam', direction: 'same' as const,
      a: { pieceId: 'front', from: 'front:cut:1', to: 'front:cut:2' },
      b: { pieceId: 'back', from: 'back:cut:1', to: 'back:cut:2' },
    }];
    const fixture = applyShirtCustomSeams(applyShirtPieceEdits(base, edits), custom);
    expect(shirtSeamCheckGeometry(fixture, fixture.seams[0]!)?.lengths).toEqual([130, 130]);
    const placements = initialFashionCraftPlacements(fixture);
    const input = prepareFashionCraftInput(fixture, placements, {
      bodyPositionsM: new Float32Array(48), bodyTriangles: new Uint32Array(12),
    });
    expect(input.seams[0]!.chainMetrics?.lengthsM).toEqual([0.13, 0.13]);
    expect(makeShirtPatternDxf(fixture, source).blob.size).toBeGreaterThan(0);
    const { blob } = await makeShirtProjectDownload(fixture, source, {
      placements, editable: { draftName: 'Allowance regression', geometry, edits, seams: custom },
    });
    const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const project = parseShirtProject(JSON.parse(new TextDecoder().decode(zip['project.json'])));
    expect(project.seamAllowances).toEqual([{ pieceId: 'front', millimetres: 0 }]);
    expect(project.editable?.edits.front?.allowanceProfile).toEqual(profile);
  });
});
