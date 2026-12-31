import { baseDxf, SPEC_RUL, P } from '../../../../../scripts/pattern-import/rul-fixture';
import { describe, expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { bboxOf, closestOnPolyline, simplify } from 'lib/pattern-import/write/geom';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';
import { readLekaloShirtCatalog } from '../fixture';
import { makeShirtGradedCutsDxf, makeShirtGradedDxf } from '../export-pattern';
import { captureSizeRange } from './size-archive';
import { defaultProduction } from '../production-check';
import { prepareCardDxf } from '../export-pattern';
import { checkGradedCuts } from './cut-check';
import { checkRulePackage } from './exchange-rules';
import { zipRulPair } from 'lib/pattern-import/adapters/rul';
import { readShirtPatternSource } from '../pattern-source';
import {
  applyWorkspacePattern,
  withWorkspaceBoundary,
  workspacePatternKey,
} from '../workspace-pieces';
import {
  fittedCut,
  fittedStations,
  gradingBaseFor,
  localFittingCuts,
  projectFittingGrade,
  readDeskPattern,
} from './fitting';
import {
  pointValues,
  readPieceGrading,
  previewGradeEdit,
  commitGradeEdit,
  insertGradePoint,
} from './operations';
import { matchRuleRing, matchAssemblyRing } from './rul';
import { buildSeries } from './series';
import { changeSeriesSize, rebaseSeries } from './size-change';

const square = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 100, y: 80 },
  { x: 0, y: 75 },
];

describe('RUL correspondence', () => {
  it('places a manual station on a rebased import and retains the native cut on the working desk', async () => {
    const files = {
      file: new File([baseDxf()], 'B9000-FRONT.dxf'),
      rul: new File([SPEC_RUL], 'B9000-FRONT.rul'),
    };
    const { fixture } = await readShirtPatternSource(files, '36');
    const piece = fixture.pieces[0].pieceId;
    const model = readPieceGrading(fixture, { removed: [], pieces: [] }, piece);
    const rebased = rebaseSeries(model, '38');
    const inserted = insertGradePoint(readPieceGrading(fixture, rebased, piece), 'P5', 0, 0.5);
    const next = readPieceGrading(applyWorkspacePattern(fixture, inserted), inserted, piece);
    expect(next.stale.size).toBe(0);
    expect(next.rings.get('38')?.anchors.get('P5')).toEqual({ x: 96.5, y: 0 });
    expect(next.rings.get('36')?.outline).toEqual(model.rings.get('36')?.outline);
    expect(next.rings.get('36')?.bindings.has('P5')).toBe(false);
    const target = (await readShirtPatternSource(files, '38')).fixture;
    const projected = projectFittingGrade(target, { base: '36', geometry: inserted });
    expect(projected.pieces[0].contours[0].vertices.map((v) => v.pointMm)).toEqual(
      next.rings.get('38')?.outline,
    );
  });
  it('interleaves inserted grades with fractional seam stations, including reversed traversal', () => {
    const source = [square[0], { x: 60, y: 0 }, ...square.slice(1)];
    const row = {
      size: '38',
      original: source,
      override: source.map((p, i) => (i === 1 ? { ...p, y: -10 } : p)),
      splits: [{ id: 'p', index: 0, t: 0.5 }],
    };
    const ring = [square[1], { x: 90, y: 0 }, square[0], square[3], square[2]];
    const next = fittedStations(row, ring, [0, 0.25, 1, 2, 3], ['b', 'seam', 'a', 'd', 'c']);
    expect(next?.vertexIds).toEqual(['b', 'seam', 'p', 'a', 'd', 'c']);
    expect(next?.nativeIndices).toEqual([0, 0.5, 1, 2, 3, 4]);
    expect(next?.points[1]).toEqual({ x: 90, y: -5 });
    expect(next?.points[2]).toEqual({ x: 60, y: -10 });
    expect(
      fittedStations(
        { ...row, splits: [{ id: 'p', index: 0, t: 0.4 }] },
        ring,
        [0, 0.25, 1, 2, 3],
        ['b', 'seam', 'a', 'd', 'c'],
      ),
    ).toBeUndefined();
  });
  it('renames and omits imported sizes while retaining original rule identity and fitting', async () => {
    const files = {
      file: new File([baseDxf()], 'B9000-FRONT.dxf'),
      rul: new File([SPEC_RUL], 'B9000-FRONT.rul'),
    };
    const { fixture } = await readShirtPatternSource(files, '36');
    const piece = fixture.pieces[0].pieceId;
    const model = readPieceGrading(fixture, { removed: [], pieces: [] }, piece);
    const renamed = changeSeriesSize(model, '38', 'MED');
    const next = readPieceGrading(applyWorkspacePattern(fixture, renamed), renamed, piece);
    expect(next.sheet.sizes).not.toContain('38');
    expect(next.stale.size).toBe(0);
    expect(next.rings.get('MED')?.outline).toEqual(model.rings.get('38')?.outline);
    expect(next.sheet.anchors[2].links.find((l) => l.size === 'MED')?.ruleId).toBe('3');
    const edited = commitGradeEdit(
      renamed,
      previewGradeEdit(next, 'P3', { size: 'MED', mode: 'base', scope: 'only', value: { x: 12 } }),
    );
    const updated = readPieceGrading(applyWorkspacePattern(fixture, edited), edited, piece);
    const target = (await readShirtPatternSource(files, '38')).fixture;
    expect(
      projectFittingGrade(target, { base: '36', geometry: edited }).pieces[0].contours[0]
        .vertices[3].pointMm.x,
    ).toBe(212);
    const reverted = changeSeriesSize(updated, 'MED', '38');
    expect(
      pointValues(
        readPieceGrading(applyWorkspacePattern(fixture, reverted), reverted, piece),
        'P3',
      ).get('38')?.x,
    ).toBe(12);
    const removed = changeSeriesSize(updated, 'MED');
    const reopened = readPieceGrading(applyWorkspacePattern(fixture, removed), removed, piece);
    expect(reopened.sheet.sizes).not.toContain('MED');
    expect(reopened.sheet.sizes).not.toContain('38');
    expect(model.rings.get('38')?.outline[3].x).toBe(203);
  });
  it('inserts a derived size between two verified RUL outlines', async () => {
    const { fixture } = await readShirtPatternSource(
      {
        file: new File([baseDxf()], 'B9000-FRONT.dxf'),
        rul: new File([SPEC_RUL], 'B9000-FRONT.rul'),
      },
      '36',
    );
    const id = fixture.pieces[0].pieceId;
    const model = readPieceGrading(fixture, { removed: [], pieces: [] }, id);
    const order = [...model.sheet.sizes];
    order.splice(order.indexOf('38'), 0, '37');
    const state = buildSeries(model, order, 'between');
    const next = readPieceGrading(applyWorkspacePattern(fixture, state), state, id);
    expect(next.stale.size).toBe(0);
    expect(pointValues(next, 'P3').get('37')?.x).toBeCloseTo(1.5);
    expect(
      next.sheet.anchors.every((a) =>
        a.links.some((l) => l.size === '37' && l.source === 'derived' && !l.ruleId),
      ),
    ).toBe(true);
    expect(next.rings.get('38')?.outline).toEqual(model.rings.get('38')?.outline);
  });
  it('carries edited cuts into fitting and its ZIP without forking or overwriting local geometry', async () => {
    const file = new File([baseDxf()], 'B9000-FRONT.dxf');
    const rul = new File([SPEC_RUL], 'B9000-FRONT.rul');
    const base = '36';
    const owner = await readShirtPatternSource({ file, rul }, base);
    const { fixture: target, source } = await readShirtPatternSource({ file, rul }, '38');
    const state = { removed: [], pieces: [] };
    const pieceId = owner.fixture.pieces[0].pieceId;
    const model = readPieceGrading(owner.fixture, state, pieceId);
    const geometry = commitGradeEdit(
      state,
      previewGradeEdit(model, 'P3', {
        size: '38',
        mode: 'base',
        scope: 'outward',
        value: { x: 12 },
      }),
    );
    expect(gradingBaseFor(owner.fixture, geometry)).toBe(base);
    const projection = projectFittingGrade(target, { base, geometry });
    expect(gradingBaseFor(projection, state)).toBe(base);
    const expected = applyWorkspacePattern(owner.fixture, geometry).gradeContours.get(pieceId)!;
    const cut = (f: typeof target) => f.pieces[0].contours[0].vertices.map((v) => v.pointMm);
    expect(cut(target)[3].x).toBe(203);
    expect(cut(projection)[3].x).toBe(212);
    const edited = applyWorkspacePattern(owner.fixture, geometry);
    const snapshot = await captureSizeRange(edited, owner.source, rul);
    const prepared = await prepareCardDxf(edited, owner.source, {
      ...defaultProduction(edited),
      geometry,
      sizeSnapshot: snapshot,
      explainIncomplete: true,
    });
    expect(prepared?.input.job.pieces[0].sizes.find((s) => s.sizeToken === '38')?.cut).toEqual(
      cut(projection),
    );
    expect(cut(snapshot!.peers.get('38')!)[3].x).toBe(203);
    expect(cut(projection)).toEqual(expected.get('38'));
    expect(projection.gradeContours.get(pieceId)!.get('40')).toEqual(expected.get('40'));
    expect(projection.tableProjection.pieces[0].contours[0].vertices.map((v) => v.pointMm)).toEqual(
      cut(projection),
    );
    const independent = withWorkspaceBoundary(state, target, {
      pieceId,
      role: 'cut-boundary',
      points: cut(target).map((p) => ({ ...p, x: p.x + 1 })),
      vertexIds: target.pieces[0].contours[0].vertices.map((v) => v.vertexId),
    });
    expect(cut(applyWorkspacePattern(projection, independent))[3].x).toBe(204);
    expect(localFittingCuts(projection, independent)).toHaveLength(1);
    const conflict = await captureSizeRange(
      applyWorkspacePattern(projection, independent),
      source,
      rul,
    );
    expect(() => conflict!.productionPeers!(independent)).toThrow(/independent cuts/);
    expect(localFittingCuts(projection, state)).toEqual([]);
    expect(cut(projection)[3].x).toBe(212);
    const { blob } = await makeShirtProjectDownload(projection, source, {
      placements: projection.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
        pieceId,
        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
      })),
      gradingRules: rul,
      editable: { geometry: state, edits: {}, seams: [], gradingOrigin: projection.gradingOrigin },
    });
    const archive = await readShirtProjectArchive(new File([blob], 'fit.zip'));
    expect(archive.project.gradeSizes).toEqual(model.sheet.sizes);
    const files = archive.document;
    if (!('file' in files)) throw new Error('Expected imported project');
    expect(files.gradingBase).toBe(base);
    const restored = await readDeskPattern(files, files.size, archive.editable.gradingOrigin);
    expect(cut(restored.fixture)).toEqual(expected.get('38'));
    const baseFixture = (await readShirtPatternSource(files, base)).fixture;
    expect('originKey' in restored && restored.originKey).toBe(workspacePatternKey(baseFixture));
    expect(workspacePatternKey(restored.fixture)).not.toBe(workspacePatternKey(baseFixture));
    expect(archive.editable.geometry.grading).toBeUndefined();
    expect(archive.editable.gradingOrigin?.geometry.grading).toEqual(geometry.grading);
  });
  it('moves verified split stations and refuses to fit stale or unverified contours', () => {
    const ring = [square[0], { x: 30, y: 0 }, ...square.slice(1), { x: 0, y: 37.5 }];
    const native = [0, 0.25, 1, 2, 3, 3.5];
    const row = { size: '38', original: square, override: [{ x: 4, y: 0 }, ...square.slice(1)] };
    const moved = fittedCut(row, ring, native)!;
    expect(moved[1]).toEqual({ x: 33, y: 0 });
    expect(moved[5]).toEqual({ x: 2, y: 37.5 });
    expect(fittedCut({ ...row, original: undefined }, ring, native)).toBeUndefined();
    expect(fittedCut(row, ring, [0, 0.4, 1, 2, 3, 3.5])).toBeUndefined();
    expect(fittedCut(row, moved, native)).toBeUndefined();
  });
  it('keeps the direction of a slanted slit through graded DXF without relaxing the notch check', async () => {
    const slit =
      '  0\r\nLINE\r\n  8\r\n4\r\n 10\r\n100\r\n 20\r\n0\r\n 30\r\n0\r\n 11\r\n103\r\n 21\r\n4\r\n 31\r\n0\r\n';
    const file = new File([baseDxf().replace(P('4', 100, 0), slit)], 'front.dxf');
    const rul = new File([SPEC_RUL], 'front.rul');
    const { fixture, source } = await readShirtPatternSource({ file, rul }, '36');
    const marked = makeShirtGradedDxf(fixture, source, fixture.sizeOptions, {
      pieces: [],
      removed: [],
    })!;
    const proof = await checkGradedCuts(marked);
    expect(proof.checks.filter((c) => c.state === 'required')).toEqual([]);
    const base = proof.outlines!.find((o) => o.size === '36')!;
    const n = base.artwork!.features!.notches[0];
    expect(n.seg[1].x - n.at.x).toBeCloseTo(3, 4);
    expect(n.seg[1].y - n.at.y).toBeCloseTo(4, 4);
    const wrong = structuredClone(marked.pieces);
    wrong[0].sizes.find((s) => s.sizeToken === '36')!.notches[0].seg[1].x += 0.08;
    const mismatch = await checkGradedCuts({ ...marked, pieces: wrong });
    expect(mismatch.file).toBeUndefined();
    expect(mismatch.outlines!.find((o) => o.size === '36')!.issues).toContain('notches');
  });
  it('exports every size from an edited import and preserves the original and the local exception', async () => {
    const file = new File([baseDxf()], 'B9000-FRONT.dxf');
    const rul = new File([SPEC_RUL], 'B9000-FRONT.rul');
    const { fixture, source } = await readShirtPatternSource({ file, rul }, '36');
    const piece = fixture.pieces[0].pieceId;
    const state = { removed: [], pieces: [] };
    const model = readPieceGrading(fixture, state, piece);
    const id = model.sheet.anchors[0].id;
    const geometry = commitGradeEdit(
      state,
      previewGradeEdit(model, id, { size: '38', mode: 'base', scope: 'only', value: { x: 1.75 } }),
    );
    const updated = applyWorkspacePattern(fixture, geometry);
    const fileOut = makeShirtGradedCutsDxf(updated, source, model.sheet.sizes)!;
    const check = await checkGradedCuts(fileOut);
    expect(check.checks.filter((c) => c.state === 'required')).toEqual([]);
    expect(check.file?.blob).toBe(fileOut.blob);
    const marked = makeShirtGradedDxf(updated, source, model.sheet.sizes, geometry)!;
    const proof = await checkGradedCuts(marked);
    expect(proof.checks.filter((c) => c.state === 'required')).toEqual([]);
    expect(
      marked.pieces[0].sizes.every((s) => s.notches.length === 1 && s.drills.length === 1),
    ).toBe(true);
    expect(proof.file?.blob).toBe(marked.blob);
    await expect(checkRulePackage(check, '36')).rejects.toThrow(/marks/);
    await expect(checkRulePackage(proof, 'UNKNOWN')).rejects.toThrow(/base size/i);
    for (const [field, expected] of [
      ['drills', 'drills'],
      ['notches', 'notches'],
      ['cut', 'vertices'],
    ] as const) {
      const damaged = structuredClone(marked.pieces);
      damaged[0].sizes[0][field].pop();
      const rejected = await checkGradedCuts({ ...marked, pieces: damaged });
      expect(rejected.file).toBeUndefined();
      expect(rejected.checks.find((c) => c.state === 'required')?.label).toContain(expected);
    }
    const renamed = structuredClone(marked.pieces);
    renamed[0].identity += '_other';
    await expect(
      checkRulePackage({ ...proof, file: { ...marked, pieces: renamed } }, '36'),
    ).rejects.toThrow(/correspondence/);
    const rebuilt = await checkRulePackage(proof, '36', {
      rules: rul,
      sheets: new Map(geometry.grading!.sheets.map((s) => [s.pieceId, s])),
    });
    expect(rebuilt.audit?.join('\n')).toMatch(/Source B9000 · mm · 3 rules/);
    expect(rebuilt.audit?.join('\n')).toMatch(/Local values baked in · P1\/38/);
    expect(rebuilt.audit?.filter((l) => l.includes('positions verified'))).toHaveLength(4);
    expect(rebuilt.outlines).toHaveLength(model.sheet.sizes.length);
    expect(rebuilt.outlines?.every((row) => row.cut.distance?.within)).toBe(true);
    const wrongCut = structuredClone(marked.pieces);
    wrongCut[0].sizes[0].cut = wrongCut[0].sizes[0].cut.map((p) => ({ ...p, x: p.x + 1 }));
    await expect(
      checkRulePackage({ ...proof, file: { ...marked, pieces: wrongCut } }, '36'),
    ).rejects.toMatchObject({
      outlines: expect.arrayContaining([
        expect.objectContaining({
          issues: expect.arrayContaining([expect.stringContaining('cut · 1.')]),
        }),
      ]),
    });
    const wrongMarks = structuredClone(marked.pieces);
    wrongMarks[0].sizes[0].drills = [];
    await expect(
      checkRulePackage({ ...proof, file: { ...marked, pieces: wrongMarks } }, '36'),
    ).rejects.toThrow(/drills/);
    const pair = zipRulPair(await rebuilt.archive!.blob.arrayBuffer())!;
    const { fixture: fresh } = await readShirtPatternSource(
      {
        file: new File([pair.dxf.bytes], pair.dxf.name),
        rul: new File([pair.rul.bytes], pair.rul.name),
      },
      '36',
    );
    const standalone = readPieceGrading(fresh, state, fresh.pieces[0].pieceId);
    const anchor = standalone.sheet.anchors.find(
      (a) => a.links.find((l) => l.size === '36')?.index === 0,
    )!;
    expect(pointValues(standalone, anchor.id).get('38')?.x).toBeCloseTo(1.75, 3);
    const local = commitGradeEdit(
      state,
      previewGradeEdit(standalone, anchor.id, {
        size: '38',
        mode: 'base',
        scope: 'only',
        value: { x: 3 },
      }),
    );
    const edited = readPieceGrading(
      applyWorkspacePattern(fresh, local),
      local,
      fresh.pieces[0].pieceId,
    );
    expect(pointValues(edited, anchor.id).get('38')?.x).toBeCloseTo(3, 3);
    expect(edited.rings.get('40')?.outline).toEqual(standalone.rings.get('40')?.outline);
    const lost = await checkGradedCuts({
      ...fileOut,
      pieces: fileOut.pieces.map((p) => ({ ...p, sizes: p.sizes.slice(1) })),
    });
    expect(lost.file).toBeUndefined();
    expect(lost.checks.some((c) => c.id === 'unmatched')).toBe(true);
    const { blob } = await makeShirtProjectDownload(updated, source, {
      placements: updated.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
        pieceId,
        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
      })),
      gradingRules: rul,
      editable: { geometry, edits: {}, seams: [] },
    });
    const archive = await readShirtProjectArchive(new File([blob], 'graded.zip'));
    expect(archive.project.gradeSizes).toEqual(model.sheet.sizes);
    const reopened = readPieceGrading(
      applyWorkspacePattern(fixture, archive.editable.geometry),
      archive.editable.geometry,
      piece,
    );
    expect(pointValues(reopened, id).get('38')?.x).toBeCloseTo(1.75);
    const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    expect(new TextDecoder().decode(zip['source/original.dxf'])).toBe(baseDxf());
    expect(new TextDecoder().decode(zip['source/grade.rul'])).toBe(SPEC_RUL);
    const cuts = await readLekaloShirtCatalog(
      new Uint8Array(zip['patterns/graded-cuts.dxf']).buffer,
      'cuts.dxf',
    );
    expect(cuts.gradeContours.size).toBe(1);
    const exported = [...cuts.gradeContours.values()][0];
    expect(new Set(exported.keys())).toEqual(new Set(model.sheet.sizes));
    const base = model.sheet.base;
    const before = bboxOf(reopened.rings.get(base)!.outline);
    const after = bboxOf(exported.get(base)!);
    for (const size of model.sheet.sizes) {
      // Remove only the common sheet translation, never a per-size shift.
      const written = exported.get(size)!.map((p) => ({
        x: p.x - after.minX + before.minX,
        y: p.y - after.minY + before.minY,
      }));
      const expected = reopened.rings.get(size)!.outline;
      const original = model.rings.get(size)!.outline;
      // B9000 has a collinear station halfway up B–C. A cut-only file can
      // preserve the shape even when the station is no longer addressable.
      for (const p of expected)
        expect(closestOnPolyline(p, written, true).d, size).toBeLessThan(1e-6);
      for (const p of written)
        expect(closestOnPolyline(p, expected, true).d, size).toBeLessThan(1e-6);
      const corners = simplify(written, true, 1e-8);
      expect(matchRuleRing(simplify(expected, true, 1e-8), corners), size).toBeDefined();
      const unedited = matchRuleRing(simplify(original, true, 1e-8), corners);
      if (size === '38') expect(unedited).toBeUndefined();
      else expect(unedited, size).toBeDefined();
      expect(written, size).toHaveLength(expected.length);
      expect(matchRuleRing(expected, written), size).toBeDefined();
    }
  });
  it('projects only verified fractional assembly splits without changing source rule slots', () => {
    const ring = [square[0], { x: 30, y: 0 }, ...square.slice(1), { x: 0, y: 37.5 }];
    const indices = [0, 0.25, 1, 2, 3, 3.5];
    expect(matchRuleRing(square, ring)).toBeUndefined();
    expect(matchAssemblyRing(square, ring, indices)).toEqual([0, 2, 3, 4]);
    expect(matchAssemblyRing(square, ring, [0, 0.5, 1, 2, 3, 3.5])).toBeUndefined();
    expect(matchAssemblyRing(square, ring, [0, 1, 2, 3])).toBeUndefined();
    expect(matchAssemblyRing(square, ring, [0, 0.25, 1, 2, 4, 4.5])).toBeUndefined();
  });
  it('checks every station after a translation, reversal and cyclic start change', () => {
    const runtime = [2, 1, 0, 3].map((i) => ({ x: square[i].x + 100, y: square[i].y - 35 }));
    expect(matchRuleRing([...square, square[0]], runtime)).toEqual([2, 1, 0, 3, 2]);
    expect(
      matchRuleRing(
        square,
        runtime.map((p, i) => (i === 1 ? { ...p, x: p.x + 1 } : p)),
      ),
    ).toBeUndefined();
    expect(matchRuleRing(square, runtime.slice(0, 3))).toBeUndefined();
  });
  it('rejects an ambiguous mapping even when counts and coordinates agree', () => {
    const doubled = [...square, ...square];
    expect(matchRuleRing(doubled, doubled)).toBeUndefined();
  });
  it('imports exact tagged slots on B9000, preserving interpolated stations and independent sizes', async () => {
    const { fixture } = await readShirtPatternSource(
      {
        file: new File([baseDxf()], 'B9000-FRONT.dxf'),
        rul: new File([SPEC_RUL], 'B9000-FRONT.rul'),
      },
      '36',
    );
    const piece = fixture.pieces[0].pieceId;
    const state = { removed: [], pieces: [] };
    const model = readPieceGrading(fixture, state, piece);
    expect(model.sheet.sizes).toEqual(['34', '36', '38', '40', '42', '44', '46', '48']);
    expect(model.sheet.anchors).toHaveLength(4);
    expect(model.sheet.anchors.flatMap((a) => a.links)).toHaveLength(32);
    expect(model.sheet.anchors.every((a) => a.links.every((l) => l.source === 'exact'))).toBe(true);
    const anchor = model.sheet.anchors.find((a) => a.links[0].ruleId === '3')!;
    const before = pointValues(model, anchor.id);
    const edit = previewGradeEdit(model, anchor.id, {
      size: '38',
      mode: 'base',
      scope: 'only',
      value: { x: before.get('38')!.x + 1 },
    });
    const saved = commitGradeEdit(state, edit);
    const reopened = readPieceGrading(applyWorkspacePattern(fixture, saved), saved, piece);
    const after = pointValues(reopened, anchor.id);
    expect(after.get('38')!.x - before.get('38')!.x).toBeCloseTo(1);
    expect(after.get('40')).toEqual(before.get('40'));
    expect(
      reopened.sheet.anchors.find((a) => a.id === anchor.id)?.links.find((l) => l.size === '38'),
    ).toMatchObject({ exception: true, ruleId: '3' });
  });
});
