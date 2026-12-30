import { expect, it } from 'vitest';
import { baseDxf, SPEC_RUL, V } from '../../../../../scripts/pattern-import/rul-fixture';
import { readShirtPatternSource } from '../pattern-source';
import { makeShirtGradedCutsDxf } from '../export-pattern';
import {
  applyWorkspacePattern,
  workspacePatternSchema,
  type WorkspacePatternGeometry,
} from '../workspace-pieces';
import { commitGradeEdit, pointValues, previewGradeEdit, readPieceGrading } from './operations';
import { applyRevision } from './revision';
import { readContourFiles, registeredCuts, cornerPairs } from './contour-files';
import { reviewContourSet } from './contour-review';

async function setup() {
  const file = new File([baseDxf()], 'B9000.dxf');
  const rul = new File([SPEC_RUL], 'B9000.rul');
  const { fixture } = await readShirtPatternSource({ file }, '36');
  const { fixture: graded, source } = await readShirtPatternSource({ file, rul }, '36');
  const initial: WorkspacePatternGeometry = { pieces: [], removed: [] };
  const id = fixture.pieces[0].pieceId;
  const open = (state: WorkspacePatternGeometry) =>
    readPieceGrading(applyWorkspacePattern(fixture, state), state, id);
  const original = readPieceGrading(graded, initial, id);
  const exportFile = makeShirtGradedCutsDxf(graded, source, original.sheet.sizes)!;
  const combined = new File([exportFile.blob], 'sizes.dxf');
  return { model: open(initial), open, combined, original };
}

it('restores editable size points from the actual graded DXF without loading a RUL, for one transaction only', async () => {
  const { model, open, combined, original } = await setup();
  const set = await readContourFiles(model, [combined]);
  expect(model.sheet.anchors).toHaveLength(0);
  expect(set.files[0].cuts.filter((c) => c.use)).toHaveLength(8);
  expect(set.order).toEqual(original.sheet.sizes);
  const review = reviewContourSet(model, set);
  expect(review.added).toHaveLength(7);
  expect(review.restored).toBe(28);
  expect(model.sheet.anchors).toHaveLength(0);
  expect(model.rings.size).toBe(1);
  expect(() => applyRevision({ ...model.workspace }, review, new Map())).toThrow(/changed/);
  const next = applyRevision(model.workspace, review, new Map());
  const restored = open(workspacePatternSchema.parse(JSON.parse(JSON.stringify(next))));
  expect(restored.sheet.sizes).toEqual(original.sheet.sizes);
  expect(restored.stale.size).toBe(0);
  expect(
    restored.sheet.anchors.every(
      (a) => a.links.length === 8 && a.links.every((l) => l.source === 'fitted' && !l.ruleId),
    ),
  ).toBe(true);
  for (const [size, ring] of original.rings) {
    const points = restored.rings.get(size)!.outline;
    expect(points).toHaveLength(ring.outline.length);
    ring.outline.forEach((p, i) => {
      expect(points[i].x).toBeCloseTo(p.x, 9);
      expect(points[i].y).toBeCloseTo(p.y, 9);
    });
  }
  const id = restored.sheet.anchors.find((a) => a.links[0].index === 3)!.id;
  expect(pointValues(restored, id).get('38')?.x).toBeCloseTo(3);
  const again = reviewContourSet(restored, await readContourFiles(restored, [combined]));
  expect(again.rows).toHaveLength(0);
  expect(again.model).toBe(restored);
  const edited = open(
    commitGradeEdit(
      restored.workspace,
      previewGradeEdit(restored, id, { mode: 'base', size: '38', scope: 'only', value: { x: 6 } }),
    ),
  );
  expect(pointValues(edited, id).get('38')?.x).toBeCloseTo(6);
  expect(pointValues(edited, id).get('40')).toEqual(pointValues(restored, id).get('40'));
  expect(reviewContourSet(edited, set).rows).toHaveLength(0);
});

it('matches a combined DXF and one DXF per size regardless of file order, then resolves a revised cut against local edits', async () => {
  const { model, open, combined, original } = await setup();
  const all = reviewContourSet(model, await readContourFiles(model, [combined]));
  const split = (size: string, x?: number) => {
    const ring = original.rings.get(size)!.outline;
    const sample = original.rings.get('36')!.outline;
    const dxf = baseDxf({ size, sample: size }).replace(
      sample.map((p) => V(p.x, p.y)).join(''),
      ring.map((p, i) => V(i === 3 && x !== undefined ? x : p.x, p.y)).join(''),
    );
    return new File([dxf], 'front-' + size + '.dxf');
  };
  const files = await readContourFiles(
    model,
    [...original.sheet.sizes].reverse().map((s) => split(s)),
  );
  for (const f of files.files) f.position = 'drawn';
  const separate = reviewContourSet(model, files);
  expect(separate.model.sheet.sizes).toEqual(all.model.sheet.sizes);
  expect(separate.restored).toEqual(all.restored);
  for (const [size, ring] of separate.model.rings) {
    const expected = all.model.rings.get(size)!.outline;
    expect(ring.outline).toHaveLength(expected.length);
    ring.outline.forEach((p, i) => {
      expect(p.x).toBeCloseTo(expected[i].x, 8);
      expect(p.y).toBeCloseTo(expected[i].y, 8);
    });
  }
  const restored = open(applyRevision(model.workspace, separate, new Map()));
  const id = restored.sheet.anchors.find((a) => a.links[0].index === 3)!.id;
  const local = open(
    commitGradeEdit(
      restored.workspace,
      previewGradeEdit(restored, id, { mode: 'base', size: '38', scope: 'only', value: { x: 6 } }),
    ),
  );
  const files2 = await readContourFiles(local, [split('38', 208)]);
  files2.files[0].position = 'drawn';
  const incoming = reviewContourSet(local, files2);
  expect(incoming.rows[0].conflicts).toContainEqual(expect.objectContaining({ index: 3 }));
  expect(() => applyRevision(local.workspace, incoming, new Map())).toThrow(/Resolve/);
  const choices = new Map([
    ['38', new Map(incoming.rows[0].conflicts.map((c) => [c.index, 'incoming' as const]))],
  ]);
  const updated = open(applyRevision(local.workspace, incoming, choices));
  expect(pointValues(updated, id).get('38')?.x).toBeCloseTo(8);
  expect(pointValues(updated, id).get('40')).toEqual(pointValues(local, id).get('40'));
});

it('requires explicit units, origin and unique file and size assignments for separate DXFs', async () => {
  const { model, open } = await setup();
  const file = (size: string) =>
    new File([baseDxf({ size, sample: size, units: 'unverified' })], 'FRONT-' + size + '.dxf');
  const set = await readContourFiles(model, [file('38'), file('40')]);
  for (const [i, f] of set.files.entries()) {
    expect(f.scale).toBeUndefined();
    f.cuts[0].size = i ? '40' : '38';
    f.cuts[0].use = true;
  }
  set.order = ['36', '38', '40'];
  expect(() => registeredCuts(model, set)).toThrow(/position/);
  for (const f of set.files) f.position = 'shift';
  expect(() => registeredCuts(model, set)).toThrow(/units/);
  for (const f of set.files) f.scale = 1;
  set.files[0].x = '2,5';
  set.files[1].x = '5';
  const review = reviewContourSet(model, set);
  const result = open(applyRevision(model.workspace, review, new Map()));
  expect(pointValues(result, result.sheet.anchors[0].id).get('38')?.x).toBeCloseTo(2.5);
  expect(pointValues(result, result.sheet.anchors[0].id).get('40')?.x).toBeCloseTo(5);
  const same = await readContourFiles(result, [file('40'), file('38')]);
  expect(same.files.map((f) => [f.scale, f.position, f.x])).toEqual([
    [1, 'shift', '5'],
    [1, 'shift', '2.5'],
  ]);
  expect(reviewContourSet(result, same).rows).toEqual([]);
  set.files[1].cuts[0].size = '38';
  expect(() => registeredCuts(model, set)).toThrow(/Two cuts/);
  set.files[1].file = set.files[0].file;
  expect(() => registeredCuts(model, set)).toThrow(/Repeated/);
});

it('keeps reversed manual matches with witnesses and refuses crossed or duplicate bindings', async () => {
  const { model, combined, open } = await setup();
  const set = await readContourFiles(model, [combined]);
  const cut = set.files[0].cuts.find((c) => c.size === '38')!;
  cut.points = [...cut.points].reverse();
  cut.pairs = cornerPairs(model.rings.get('36')!.outline, cut.points);
  const review = reviewContourSet(model, set);
  const result = open(applyRevision(model.workspace, review, new Map()));
  expect(
    result.sheet.rows
      .find((r) => r.size === '38')
      ?.revision?.registration?.matches.every((m) => m.manual),
  ).toBe(true);
  expect(
    result.sheet.anchors.every((a) => a.links.find((l) => l.size === '38')?.source === 'confirmed'),
  ).toBe(true);
  cut.pairs = [
    [0, 0],
    [1, 1],
    [2, 1],
  ];
  expect(() => reviewContourSet(model, set)).toThrow(/distinct/);
  cut.pairs = [
    [0, 0],
    [1, 1],
    [2, 2],
    [3, 3],
  ];
  expect(() => reviewContourSet(model, set)).toThrow(/distinct/);
});
