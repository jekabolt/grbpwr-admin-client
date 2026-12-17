import { describe, expect, it } from 'vitest';
import { garmentSnapshotFromEditor, type EditorPointMove } from './from-editor';
import {
  STUB_MIRRORS,
  goldenShirt,
  manualClock,
  stubShirtPartMap,
  stubShirtProjection,
  stubTransport,
} from './garment-edit.test-fixture';
import { createGarmentEditLink } from './link';
import { isMirrored, partMapProblem, sceneSolverFabric, type GarmentPartMap } from './part-map';
import realMap from './shirt-golden.map.json';
import { garmentKey } from './protocol';
import { garmentSnapshotProblem, type GarmentSnapshot } from './snapshot';

function read(map: GarmentPartMap, moves: readonly EditorPointMove[] = []) {
  const result = garmentSnapshotFromEditor({ projection: stubShirtProjection(), map, moves });
  if (!result.ok) throw new Error(result.problem);
  return result.snapshot;
}

const outline = (snapshot: GarmentSnapshot, id: string) => {
  const found = snapshot.panels.find((panel) => panel.id === id);
  if (!found) throw new Error(`no panel ${id}`);
  return found.outline;
};

describe('part map: the golden shirt with a stub map', () => {
  it('is 9 scene panels from 7 editor pieces, the two left ones mirrored, and 20 seams', () => {
    const map = stubShirtPartMap();
    expect(partMapProblem(map)).toBeNull();
    expect(map.panels.map(({ panel }) => panel)).toEqual(goldenShirt().panels.map(({ id }) => id));
    expect(new Set(map.panels.map(({ pieceId }) => pieceId)).size).toBe(7);
    expect(map.panels.filter(isMirrored).map(({ panel }) => panel)).toEqual(['SL_L', 'FP_L']);
    expect(map.seams).toHaveLength(20);
    expect(map.seams.every((seam) => typeof seam.stitch === 'string' && seam.stitch !== '')).toBe(
      true,
    );
  });

  it('reads the editor into the snapshot the fit side expects, outlines in piece coordinates', () => {
    const shirt = goldenShirt();
    const snapshot = read(stubShirtPartMap());
    expect(garmentSnapshotProblem(snapshot)).toBeNull();
    expect(snapshot.panels.map(({ id }) => id)).toEqual(shirt.panels.map(({ id }) => id));
    expect(snapshot.seams).toEqual(shirt.seams);
    expect(snapshot.closures).toEqual(shirt.closures);
    for (const panel of shirt.panels) {
      // A mirrored copy goes out as its piece: placing it is the fit side's job (rule 9).
      const expected = outline(shirt, STUB_MIRRORS[panel.id] ?? panel.id);
      const got = outline(snapshot, panel.id);
      expect(got).toHaveLength(expected.length);
      got.forEach(([x, y], index) => {
        expect(Math.abs(x - expected[index][0])).toBeLessThan(1e-12);
        expect(Math.abs(y - expected[index][1])).toBeLessThan(1e-12);
      });
    }
    expect(outline(snapshot, 'SL_L')).toEqual(outline(snapshot, 'SL_R'));
    expect(outline(snapshot, 'FP_L')).toEqual(outline(snapshot, 'FP_R'));
  });

  it('a dragged sleeve point is one message with both sleeve panels, same outline', () => {
    const map = stubShirtPartMap();
    const garment = garmentKey(map.garment, map.size);
    const clock = manualClock();
    const transport = stubTransport(garment);
    const link = createGarmentEditLink({ garment, transport, initial: read(map), clock });
    const [x, y] = outline(goldenShirt(), 'SL_R')[10];
    const drag = [
      { contourId: 'SL_R-cut', vertexId: 'SL_R-v10', pointMm: { x: x * 1000 + 5, y: y * 1000 } },
    ];
    link.preview(read(map, drag));
    link.commit(read(map, drag));

    expect(
      transport.sent.map(({ garment: key, phase, revision, base }) => [key, phase, revision, base]),
    ).toEqual([
      ['shirt-golden@M', 'preview', 1, 0],
      ['shirt-golden@M', 'commit', 2, 1],
    ]);
    for (const edit of transport.sent) {
      expect(
        edit.changes.map((change) => (change.kind === 'outline' ? change.panel : change.kind)),
      ).toEqual(['SL_R', 'SL_L']);
      const [right, left] = edit.changes;
      if (right.kind !== 'outline' || left.kind !== 'outline') throw new Error('expected outlines');
      expect(left.outline).toEqual(right.outline);
      expect(right.outline[10][0]).toBeCloseTo(x + 0.005, 12);
    }
  });

  it('refuses an editor showing another size than the map', () => {
    const result = garmentSnapshotFromEditor({
      projection: stubShirtProjection('L'),
      map: stubShirtPartMap(),
    });
    expect(result).toEqual({
      ok: false,
      problem: 'the editor shows size L, the part map is for M',
    });
  });
});

describe('partMapProblem', () => {
  const map = stubShirtPartMap();
  const first = map.panels[0];
  const withFirst = (patch: Partial<(typeof map.panels)[number]>): GarmentPartMap => ({
    ...map,
    panels: [{ ...first, ...patch }, ...map.panels.slice(1)],
  });

  it('names what makes a map unusable', () => {
    expect(partMapProblem({ ...map, garment: '' })).toBe('garment must be a non-empty string');
    expect(partMapProblem({ ...map, size: '' })).toBe('size must be a non-empty string');
    expect(partMapProblem({ ...map, panels: [] })).toBe('the map has no panels');
    expect(partMapProblem(withFirst({ panel: '*' }))).toContain('other than "*"');
    expect(partMapProblem(withFirst({ panel: 'FP_R' }))).toBe('panel FP_R appears twice');
    expect(partMapProblem(withFirst({ pieceId: '' }))).toBe('panel BP has no editor piece');
    expect(partMapProblem(withFirst({ pieceLineKey: '' }))).toContain('piece line key');
    expect(partMapProblem(withFirst({ contour: 'hole' as unknown as 'cut-boundary' }))).toContain(
      'cut-boundary or sewing-boundary',
    );
    expect(partMapProblem(withFirst({ fabric: '' }))).toBe('panel BP has no fabric');
    expect(partMapProblem(withFirst({ placement: { a: 1, b: 2, c: 2, d: 4, e: 0, f: 0 } }))).toBe(
      'panel BP placement cannot be inverted',
    );
    expect(
      partMapProblem(withFirst({ placement: { a: 1, b: 0, c: 0, d: 1, e: Number.NaN, f: 0 } })),
    ).toBe('panel BP placement cannot be inverted');
    expect(partMapProblem({ ...map, seams: [...map.seams, map.seams[0]] })).toContain(
      'appears twice',
    );
    expect(partMapProblem({ ...map, seams: [{ key: '' }] })).toBe(
      'seam key must be a non-empty string',
    );
    expect(partMapProblem({ ...map, closures: [''] })).toBe(
      'closure key must be a non-empty string',
    );
  });

  it('wants a source and both lists, empty or not', () => {
    const loose = (patch: Record<string, unknown>) => ({ ...map, ...patch }) as GarmentPartMap;
    expect(partMapProblem(loose({ source: 'manual' }))).toBe(
      'source must be builder or reconstructed',
    );
    expect(partMapProblem(loose({ source: undefined }))).toBe(
      'source must be builder or reconstructed',
    );
    expect(partMapProblem(loose({ darts: undefined }))).toBe('darts must be a list');
    expect(partMapProblem(loose({ closures: undefined }))).toBe('closures must be a list');
    expect(partMapProblem({ ...map, darts: [], closures: [] })).toBeNull();
  });
});

describe('sceneSolverFabric', () => {
  const options = { panelFabrics: { CUFF_R: { preset: 'denim' } }, drapeFabric: 'cotton' };

  it("takes the panel's own preset first, then the garment's", () => {
    expect(sceneSolverFabric(options, 'CUFF_R')).toBe('denim');
    expect(sceneSolverFabric(options, 'BP')).toBe('cotton');
    expect(sceneSolverFabric({ drapeFabric: 'linen' }, 'BP')).toBe('linen');
  });

  it('has no answer when the scene names no fabric for the panel', () => {
    expect(sceneSolverFabric({}, 'BP')).toBeNull();
    expect(sceneSolverFabric({ panelFabrics: { BP: { preset: '' } }, drapeFabric: '' }, 'BP')).toBe(
      null,
    );
  });
});

describe('part map: the real golden shirt map', () => {
  // Rebuilt from the shirt's DXF and checked against the scene mesh (tmp/cloth-seed/editor-map).
  const real = realMap as unknown as GarmentPartMap;
  // What the golden scene says about fabric: no preset per panel, cotton for the garment. Its
  // panels also carry the display label visual-light-woven, which the solver does not read.
  const sceneFabric = { drapeFabric: 'cotton' };

  it('names the fabric the solver drapes each panel in', () => {
    for (const { panel, fabric } of real.panels)
      expect(fabric).toBe(sceneSolverFabric(sceneFabric, panel));
  });

  it('is usable, reconstructed, and names the scene the editor snapshot is diffed against', () => {
    const shirt = goldenShirt();
    expect(partMapProblem(real)).toBeNull();
    expect(real.source).toBe('reconstructed');
    expect(garmentKey(real.garment, real.size)).toBe('shirt-golden@M');
    expect(real.panels.map(({ panel }) => panel)).toEqual(shirt.panels.map(({ id }) => id));
    expect(real.panels.map(({ fabric }) => fabric)).toEqual(
      shirt.panels.map(({ fabric }) => fabric),
    );
    expect(real.seams.map(({ key, stitch }) => ({ key, stitch }))).toEqual(shirt.seams);
    expect(real.darts).toEqual(shirt.darts);
    expect(real.closures).toEqual(shirt.closures);
  });

  it('has one DXF piece per panel, the cut line, identity placement and no mirrored copy', () => {
    expect(real.panels.every(({ panel, pieceId }) => panel === pieceId)).toBe(true);
    expect(real.panels.every(({ pieceLineKey }) => pieceLineKey === undefined)).toBe(true);
    expect(real.panels.every(({ contour }) => contour === 'cut-boundary')).toBe(true);
    expect(real.panels.filter(isMirrored)).toEqual([]);
    for (const { placement } of real.panels)
      expect(placement).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  });
});
