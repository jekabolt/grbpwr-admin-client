import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { evenlySpacePlacket, fastenerCheck, placketButtonRow } from './button-row-layout';
import { readShirtDraftProject } from './draft-project';
import { initialButtonSettings, projectButtonStand } from './button-finishing';
import { toPieceFraction } from './pattern-marks';
import { applyShirtFasteners, checkFastenerFit, effectiveShirtFasteners, fastenerPoint, type ShirtFastener } from './fasteners';
import { prepareLekaloShirtFixture } from './fixture';
import { defaultLacing, lacingRowMeasurements } from './hardware';
import { shirtConstructionFeatures } from './sewing';
import { applyWorkspacePattern } from './workspace-pieces';

it('uses the diameter for locked stands and respects explicit widths when unlocked', () => {
  const outline = [
    { x: 0, y: 0 },
    { x: 0, y: 300 },
    { x: 100, y: 300 },
    { x: 100, y: 0 },
  ];
  const settings = { ...initialButtonSettings, diameterMm: 12.7, width: 18 };
  const attached = projectButtonStand(outline, [0, 1], settings);
  const manual = projectButtonStand(outline, [0, 1], { ...settings, lockWidth: false });
  expect(attached.expanded[0]!.x).toBeCloseTo(-12.7);
  expect(attached.extension[1]).toEqual(attached.expanded[0]);
  expect(manual.expanded[0]!.x).toBeCloseTo(-18);
  expect(manual.extension[1]).toEqual(manual.expanded[0]);
  expect(attached.buttons).toEqual(manual.buttons);
  expect(attached.buttons).toHaveLength(settings.count);
  expect(projectButtonStand(outline, [0, 1], { ...settings, standOnly: true }).buttons).toEqual([]);
});

const original = process.env.LEKALO_SHIRT_TEST_DXF;
it.skipIf(!original)('reflows both DXF rails and replaces all old drill symbols while preserving endpoints', async () => {
  const dxf = Uint8Array.from(await readFile(original!)).buffer;
  const fixture = await prepareLekaloShirtFixture(dxf);
  const old = placketButtonRow(fixture);
  expect(old).toHaveLength(6);
  for (const count of [5, 7]) {
    let next = 0;
    const layout = evenlySpacePlacket(fixture, old, count, old[2]!, () => 'new-' + ++next);
    expect(layout.pairs).toHaveLength(count);
    expect(layout.buttonPitch).toBeCloseTo(layout.holePitch, 3);
    const reflow = applyShirtFasteners(fixture, layout.pairs);
    const realized = placketButtonRow(reflow);
    expect(realized.map(({ id }) => id)).toEqual(layout.pairs.map(({ id }) => id));
    expect(effectiveShirtFasteners(reflow)).toHaveLength(count);
    expect(realized[0]).toMatchObject(old[0]!);
    expect(realized.at(-1)).toMatchObject(old.at(-1)!);
    for (const key of ['a', 'b'] as const) {
      const expected = key === 'a' ? layout.buttonPitch : layout.holePitch;
      const centers = realized.map((pair) => fastenerPoint(reflow, pair[key]));
      expect(centers.slice(1).every((point, index) => {
        const first = centers[index]!;
        return Math.abs(Math.hypot(point.x - first.x, point.y - first.y) - expected) < 0.001;
      })).toBe(true);
    }
    const marks = [...reflow.projectedFastenerMarks!];
    expect(marks.filter(({ kind }) => kind === 'drill')).toHaveLength(count);
    expect(marks.filter(({ kind }) => kind === 'internal')).toHaveLength(count);
    for (const pieceId of ['FP_R', 'FP_L'])
      expect(shirtConstructionFeatures(reflow, pieceId)?.drills.filter(({ origin, form, sizeMm }) =>
        origin === 'detected' && form === 'circle' && Math.abs((sizeMm ?? 0) - 10) < 0.02)).toEqual([]);
    const check = fastenerCheck(reflow, realized[2]!);
    expect(check.aMm).toBeGreaterThan(0);
    expect(check.bMm).toBeGreaterThan(0);
    expect(Math.abs(check.alignmentMm!)).toBeLessThan(0.2);
  }
  expect(() => evenlySpacePlacket(fixture, old, 30, { ...old[0]!, diameterMm: 35 }, () => 'new'))
    .toThrow();
});

it('reports spacing and available material around both eyelet rows', async () => {
  const { fixture } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000075', name: 'Eyelet checks', size: 'M',
  });
  const panels = applyWorkspacePattern(fixture, {
    removed: [],
    pieces: ['a', 'b'].map((id) => ({
      id, name: id, outline: [{ x: 0, y: 0 }, { x: 150, y: 0 }, { x: 150, y: 100 }, { x: 0, y: 100 }],
    })),
  });
  const lacing = { ...defaultLacing, count: 6, diameterMm: 6,
    a: { pieceId: 'a', from: 'a:cut:0', to: 'a:cut:1', reverse: false },
    b: { pieceId: 'b', from: 'b:cut:0', to: 'b:cut:1', reverse: false } };
  const rows = lacingRowMeasurements(panels, lacing);
  for (const row of rows) {
    expect(row.clearanceMm).toBeCloseTo(3);
    expect(row.minimumPitchMm).toBeCloseTo(26.4);
    expect(row.maximumPitchMm).toBeCloseTo(26.4);
  }
  expect(() => lacingRowMeasurements(panels, { ...lacing, count: 30 })).toThrow('at least 10 mm');
});


it('detects a buttonhole crossing a narrow notch and a hole too short for the button', async () => {
  const { fixture } = await readShirtDraftProject({
    kind: 'draft', id: '00000000-0000-0000-0000-000000000075', name: 'Buttonhole clearance', size: 'M',
  });
  const panels = applyWorkspacePattern(fixture, {
    removed: [],
    pieces: [{
      id: 'panel', name: 'Panel', outline: [
        [0, 0], [100, 0], [100, 100], [44, 100], [44, 85], [42, 85], [42, 100], [0, 100],
      ].map(([x, y]) => ({ x: x!, y: y! })),
    }],
  });
  const panel = panels.pieces[0]!;
  const station = (x: number, y: number) => ({ pieceId: 'panel', point: toPieceFraction(panel, { x, y }) });
  const pair: ShirtFastener = {
    id: 'pair', name: 'Pair', diameterMm: 10, holeAngle: 0,
    a: station(70, 50), b: station(45, 90),
    finish: { ...initialButtonSettings.finish, holeLengthMm: 20 },
  };
  expect(fastenerCheck(panels, pair).bMm).toBe(0);
  expect(() => checkFastenerFit(panels, pair)).toThrow('Keep the entire');
  const short = { ...pair, b: station(70, 75), finish: { ...initialButtonSettings.finish, holeLengthMm: 5 } };
  expect(fastenerCheck(panels, short).holeTooShort).toBe(true);
  expect(() => checkFastenerFit(panels, short)).toThrow('at least as long');
});
