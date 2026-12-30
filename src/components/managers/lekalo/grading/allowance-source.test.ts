import { resolveAllowance } from './allowance-rule';
import { cadTableNotchSegments } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-notch-display-v1';
import { checkRulePackage } from './exchange-rules';
import { allowanceRuns } from './allowance-runs';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from '../workspace-pieces';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';
import { readPieceGrading, commitGradeEdit } from './operations';
import { closestOnPolyline, polylineLength } from 'lib/pattern-import/write/geom';
import { makeShirtGradedDxf } from '../export-pattern';
import { checkGradedCuts } from './cut-check';
import { hintRuns } from './hint-runs';
import { addHeightCell, configureHeights } from './height-series';
import { changeSeriesSize } from './size-change';
import { gradeScene } from './view';
import { pairReadings } from './pairs';
import { makeGradeWalk, walkSample } from './walk-model';
import { previewAllowance, AllowanceNotchDecision, type NotchApproval } from './allowance';

const path = process.env.LEKALO_SHIRT_TEST_DXF;
const rules = path?.replace(/\.dxf$/i, '.rul');
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!path || !rules || !existsSync(rules))(
  'checks the imported cut and sewing stations before replacing a native allowance',
  async () => {
    vi.stubGlobal('localStorage', { getItem: () => null });
    const files = {
      file: new File([Uint8Array.from(await readFile(path!))], 'allsizes-l-m-s-xl-xs.dxf'),
      rul: new File([Uint8Array.from(await readFile(rules!))], 'allsizes-l-m-s-xl-xs.rul'),
    };
    const { fixture: source, source: originalFile } = await readShirtPatternSource(files, 'M');
    let workspace: WorkspacePatternGeometry = { pieces: [], removed: [] };
    const pristine = applyWorkspacePattern(source, workspace);
    const updated: string[] = [];
    for (const id of pristine.gradeContours.keys()) {
      const owner = applyWorkspacePattern(source, workspace);
      const model = readPieceGrading(owner, workspace, id);
      const art = owner.gradeArtwork?.get(id)?.get('L');
      const before = JSON.stringify(workspace);
      if (id === 'SL_R') {
        for (const mm of [8, 10]) {
          const line = previewAllowance(model, 'L', { master: 'cut', mm }).allowancePreview!.after!;
          const runs = hintRuns(line);
          expect(runs).toHaveLength(4);
          const lengths = runs.map((run) => polylineLength(run.points, false));
          expect(Math.max(...lengths)).toBeGreaterThan(540);
          expect(lengths.reduce((sum, n) => sum + n, 0)).toBeCloseTo(polylineLength(line, true), 7);
        }
        expect(() => previewAllowance(model, 'L', { master: 'cut', mm: 21 })).toThrow(
          /Notch 3 cannot be matched/,
        );
        expect(JSON.stringify(workspace)).toBe(before);
      }
      const edit = previewAllowance(model, 'L', { master: 'cut', mm: 10 });
      if (art?.features?.notches.length)
        expect(edit.allowancePreview?.kept).toBe(art.features.notches.length);
      expect(JSON.stringify(workspace)).toBe(before);
      workspace = commitGradeEdit(workspace, edit);
      updated.push(id);
    }
    expect(updated.sort()).toEqual([
      'BP',
      'BP_1',
      'BP_2',
      'CLR_3',
      'CLR_4',
      'FP_L',
      'FP_R',
      'SL_L',
      'SL_R',
    ]);
    const working = applyWorkspacePattern(source, workspace);
    const archiveOf = async (
      working: typeof pristine,
      workspace: WorkspacePatternGeometry,
      file: typeof originalFile,
    ) => {
      const { blob } = await makeShirtProjectDownload(working, file, {
        placements: working.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
          pieceId,
          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
          translationM: positionM,
          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
        })),
        gradingRules: files.rul,
        editable: { geometry: workspace, edits: {}, seams: [] },
      });
      const archive = await readShirtProjectArchive(new File([blob], 'allowances.zip'));
      if (!('file' in archive.document)) throw Error('Missing archived pattern.');
      return { ...archive, document: archive.document };
    };
    const archive = await archiveOf(working, workspace, originalFile);
    const reopened = await readShirtPatternSource(archive.document, 'M');
    const saved = archive.editable.geometry;
    const restored = applyWorkspacePattern(reopened.fixture, saved);
    for (const id of updated) {
      const model = readPieceGrading(restored, saved, id);
      expect(model.stale.size).toBe(0);
      expect(restored.gradeContours.get(id)).toEqual(pristine.gradeContours.get(id));
      for (const size of ['XS', 'S', 'L', 'XL']) {
        const current = restored.gradeArtwork?.get(id)?.get(size);
        const old = pristine.gradeArtwork?.get(id)?.get(size);
        if (size !== 'L') {
          expect(current?.features?.notches).toEqual(old?.features?.notches);
          expect(current?.sewing).toEqual(old?.sewing);
          continue;
        }
        expect(current?.sewing).toEqual(working.gradeArtwork?.get(id)?.get(size)?.sewing);
        expect(current?.sewing).not.toEqual(old?.sewing);
        expect(model.rings.get(size)!.bindings.size).toBe(
          readPieceGrading(pristine, { pieces: [], removed: [] }, id).rings.get(size)!.bindings
            .size,
        );
        expect(restored.gradedFusingSources?.get(id)?.get(size)?.sewing).toEqual(current?.sewing);
        expect(current?.features?.notches).toEqual(
          working.gradeArtwork?.get(id)?.get(size)?.features?.notches,
        );
        expect(current?.features?.notches.length).toBe(old?.features?.notches.length);
        for (const [i, n] of current!.features!.notches.entries()) {
          const { seamSourceAt, ...stroke } = n;
          expect(stroke).toEqual(old!.features!.notches[i]);
          expect(closestOnPolyline(seamSourceAt!, current!.sewing!, true).d).toBeLessThan(1e-6);
        }
        if (id === 'FP_R' || id === 'SL_R' || id === 'SL_L' || id === 'CLR_4') {
          const again = previewAllowance(model, size, { master: 'cut', mm: 8 });
          const changed = again.layer!.fixture.gradeArtwork!.get(id)!.get(size)!;
          expect(changed.features!.notches[0].at).toEqual(current!.features!.notches[0].at);
          expect(changed.features!.notches[0].seamSourceAt).not.toEqual(
            current!.features!.notches[0].seamSourceAt,
          );
          const frozen = previewAllowance(model, size, { master: 'independent' });
          const result = applyWorkspacePattern(reopened.fixture, commitGradeEdit(saved, frozen));
          expect(result.gradeArtwork?.get(id)?.get(size)).toEqual(current);
        }
        const reverse = () =>
          previewAllowance(model, size, {
            master: 'sewing',
            profile: { defaultMm: 15, edges: [], corners: [] },
          });
        if (id === 'CLR_3' || id === 'CLR_4') {
          const moved = reverse();
          expect(moved.allowancePreview).toMatchObject({ matched: 326, moved: 5, kept: 0 });
        } else if (id === 'SL_R' || id === 'SL_L' || id === 'BP' || id === 'BP_2') {
          expect(reverse().allowancePreview).toMatchObject({
            matched: model.sheet.anchors.length,
            moved: old!.features!.notches.length,
          });
        } else expect(reverse).toThrow(AllowanceNotchDecision);
      }
    }
    const sleeve = 'SL_R';
    const readSleeve = (state: WorkspacePatternGeometry) =>
      readPieceGrading(applyWorkspacePattern(reopened.fixture, state), state, sleeve);
    const grid = configureHeights(readSleeve(saved), 170, [170, 176, 182, 188]);
    const tall = addHeightCell(readSleeve(grid), 'L', 176);
    const tallSleeve = readSleeve(tall.state);
    const artAt = (m: typeof tallSleeve, size: string) =>
      m.fixture.gradeArtwork!.get(sleeve)!.get(size)!;
    const primary = artAt(tallSleeve, 'L');
    const originalStrokes = primary.features!.notches;
    expect(originalStrokes).toHaveLength(3);
    const positions = (m: typeof tallSleeve, key: string) =>
      artAt(m, key).features!.notches.map(({ at, seg, seamSourceAt, depthMm }) => ({
        at,
        seg,
        seamSourceAt,
        depthMm,
      }));
    expect(positions(tallSleeve, tall.key)).toEqual(positions(tallSleeve, 'L'));
    const rebuildHeight = (m: typeof tallSleeve, key: string, defaultMm: number) =>
      previewAllowance(m, key, {
        master: 'sewing',
        profile: { defaultMm, edges: [], corners: [] },
      });
    const rebuiltCut = rebuildHeight(tallSleeve, tall.key, 15);
    expect(rebuiltCut.allowancePreview).toMatchObject({
      matched: tallSleeve.sheet.anchors.length,
      moved: 3,
      kept: 0,
    });
    const wider = readSleeve(commitGradeEdit(tall.state, rebuiltCut));
    const cutAt = (m: typeof wider, key: string) => m.rings.get(key)!.outline;
    expect(artAt(wider, tall.key).sewing).toEqual(artAt(tallSleeve, tall.key).sewing);
    expect(cutAt(wider, tall.key)).not.toEqual(cutAt(tallSleeve, tall.key));
    expect(positions(wider, 'L')).toEqual(positions(tallSleeve, 'L'));
    for (const [i, mark] of positions(wider, tall.key).entries()) {
      expect(mark.at).not.toEqual(originalStrokes[i].at);
      expect(mark.seamSourceAt).toEqual(originalStrokes[i].seamSourceAt);
      expect(closestOnPolyline(mark.at, cutAt(wider, tall.key), true).d).toBeLessThan(1e-6);
    }
    const frontFor = (state: WorkspacePatternGeometry) =>
      readPieceGrading(applyWorkspacePattern(reopened.fixture, state), state, 'FP_R');
    const frontGrid = configureHeights(frontFor(wider.workspace), 170, [170, 176]);
    const both = addHeightCell(frontFor(frontGrid), 'L', 176).state;
    const joined = readSleeve(both);
    const armhole = joined.fixture.seams.find((s) => s.operationNumber === 100)!;
    const inspect = (m: typeof joined, op = armhole, key = tall.key) =>
      pairReadings(m.fixture, m, gradeScene(m), op, undefined, undefined, key, undefined, key)[0];
    const beforePreview = JSON.stringify(both);
    const initial = inspect(joined);
    expect(initial.partnerCut?.model.sheet.pieceId).toBe('FP_R');
    expect(makeGradeWalk(initial)).toBeUndefined();
    const local = initial.stitchingPreview!;
    expect(local.localStitching).toBeTruthy();
    expect(local.walkSource?.projection.sizeToken).toBe(tall.key);
    expect(local.walkSource?.pieces).toHaveLength(2);
    expect(local.walkSource?.seams).toHaveLength(1);
    expect(local.a).toBeCloseTo(267.28, 2);
    expect(local.b).toBeCloseTo(266.87, 2);
    expect(local.source).toBe('No target');
    expect(local.target).toBeUndefined();
    expect(inspect(frontFor(both)).stitchingPreview?.localStitching).toBe(local.localStitching);
    const walk = makeGradeWalk(local)!;
    expect(walk.plan?.sections).toHaveLength(2);
    expect(walk.plan?.sections[1].deltaMm).toBeCloseTo(0.134, 3);
    expect(walkSample(walk, 0.8)?.contacts.map((c) => c.pieceId)).toEqual(['SL_R', 'FP_R']);
    expect(inspect(joined, armhole, 'L').stitchingPreview).toBeUndefined();
    expect(inspect(joined, { ...armhole, plannedRatio: 1.04 }).stitchingPreview).toBeUndefined();
    expect(
      inspect(joined, {
        ...armhole,
        sideA: { ...armhole.sideA, samples: armhole.sideA.samples.slice(1) },
      }).stitchingPreview,
    ).toBeUndefined();
    const unlinked = structuredClone(joined.sheet);
    unlinked.anchors[0].links.find((l) => l.size === tall.key)!.source = 'fitted';
    expect(inspect({ ...joined, sheet: unlinked }).stitchingPreview).toBeUndefined();
    const broken = structuredClone(joined.sheet);
    broken.anchors[25].links.find((l) => l.size === tall.key)!.index++;
    expect(inspect({ ...joined, sheet: broken }).stitchingPreview).toBeUndefined();
    const wrongMark = structuredClone(joined.sheet);
    wrongMark.rows.find((r) => r.size === tall.key)!.heightArtwork!.boundNotches = undefined;
    expect(inspect({ ...joined, sheet: wrongMark }).stitchingPreview).toBeUndefined();
    expect(JSON.stringify(both)).toEqual(beforePreview);
    const pairedArchive = await archiveOf(joined.fixture, both, reopened.source);
    const restoredPair = await readShirtPatternSource(pairedArchive.document, 'M');
    const restoredState = pairedArchive.editable.geometry;
    const afterReload = readPieceGrading(
      applyWorkspacePattern(restoredPair.fixture, restoredState),
      restoredState,
      sleeve,
    );
    expect(inspect(afterReload).stitchingPreview?.localStitching === local.localStitching).toBe(
      true,
    );
    console.log(
      '2D L/176 · verified stitching before and after archive',
      local.a,
      local.b,
      walk.plan?.sections.map((s) => s.deltaMm),
    );
    // A copy of an already offset cut must keep the original RUL witnesses
    // even after deleting the intermediate height. Repeating the operation
    // must not accumulate offsets or move marks on the sewing line.
    const second = addHeightCell(wider, 'L', 188, tall.key);
    const alone = readSleeve(changeSeriesSize(readSleeve(second.state), tall.key));
    const repeated = rebuildHeight(alone, second.key, 12).layer!;
    const direct = rebuildHeight(tallSleeve, tall.key, 12).layer!;
    expect(cutAt(repeated, second.key)).toEqual(cutAt(direct, tall.key));
    expect(positions(repeated, second.key)).toEqual(positions(direct, tall.key));
    const back = rebuildHeight(repeated, second.key, 10).layer!;
    expect(cutAt(back, second.key)).toEqual(cutAt(tallSleeve, 'L'));
    expect(positions(back, second.key)).toEqual(positions(tallSleeve, 'L'));
    for (const anchor of back.sheet.anchors) {
      const link = anchor.links.find((l) => l.size === second.key)!;
      expect(link.source).toBe('created');
      expect(link.ruleId).toBeUndefined();
    }
    console.log('SL_R recut L/176 10 to 15, copy to L/188, remove L/176, 12 then 10 mm, no drift');
    const narrower = previewAllowance(tallSleeve, tall.key, { master: 'cut', mm: 8 });
    const committed = commitGradeEdit(tall.state, narrower);
    const highest = addHeightCell(readSleeve(committed), 'L', 188, tall.key);
    const heightArchive = await archiveOf(
      readSleeve(highest.state).fixture,
      highest.state,
      reopened.source,
    );
    const heightSource = await readShirtPatternSource(heightArchive.document, 'M');
    const heightState = heightArchive.editable.geometry;
    const heightResult = readPieceGrading(
      applyWorkspacePattern(heightSource.fixture, heightState),
      heightState,
      sleeve,
    );
    expect(heightResult.stale.size).toBe(0);
    expect(primary.features!.grain).toBeTruthy();
    for (const key of [tall.key, highest.key]) {
      const { a, b, angleDeg } = primary.features!.grain!;
      expect(artAt(heightResult, key).features!.grain).toMatchObject({ a, b, angleDeg });
      expect(artAt(heightResult, key).features!.grainDirected).toBe(
        primary.features!.grainDirected,
      );
    }
    const renamedHeight = readSleeve(changeSeriesSize(heightResult, tall.key, 'L176'));
    expect(positions(renamedHeight, 'L176')).toEqual(positions(heightResult, tall.key));
    const removedHeight = readSleeve(changeSeriesSize(renamedHeight, 'L176'));
    expect(removedHeight.rings.has(tall.key)).toBe(false);
    expect(removedHeight.rings.has('L176')).toBe(false);
    expect(positions(removedHeight, highest.key)).toEqual(positions(heightResult, highest.key));
    const rebuilt = addHeightCell(removedHeight, 'L', 176);
    expect(rebuilt.key).toBe(tall.key);
    expect(positions(readSleeve(rebuilt.state), tall.key)).toEqual(positions(heightResult, 'L'));
    expect(heightResult.rings.has('LH182')).toBe(false);
    expect(positions(heightResult, highest.key)).toEqual(positions(heightResult, tall.key));
    expect(positions(heightResult, tall.key)).toEqual(positions(narrower.layer!, tall.key));
    expect(positions(heightResult, 'L')).toEqual(positions(tallSleeve, 'L'));
    expect(positions(heightResult, 'L')[0].seamSourceAt).not.toEqual(
      positions(heightResult, highest.key)[0].seamSourceAt,
    );
    const file = makeShirtGradedDxf(
      heightResult.fixture,
      heightSource.source,
      restored.sizeOptions,
      heightState,
    )!;
    const heightProof = await checkGradedCuts(file);
    expect(heightProof.checks.filter((c) => c.state === 'required').map((c) => c.label)).toEqual(
      [],
    );
    for (const key of [tall.key, highest.key]) {
      const written = heightProof.outlines!.find((o) => o.piece === sleeve && o.size === key)!;
      expect(written.artwork!.features!.notches).toHaveLength(3);
      expect(written.artwork!.features!.grain).toBeTruthy();
      expect(written.sewing?.distance?.within).toBe(true);
    }
    console.log('SL_R L/170, L/176, L/188: 3 notches each, 10/8/8 mm allowances after ZIP + DXF');
    const exported = makeShirtGradedDxf(restored, reopened.source, restored.sizeOptions, saved)!;
    for (const id of updated) {
      const row = exported.pieces
        .find((p) => p.identity === id)
        ?.sizes.find((s) => s.sizeToken === 'L');
      const art = restored.gradeArtwork?.get(id)?.get('L');
      expect(row?.seam).toEqual(art!.sewing);
      expect(row?.notches).toEqual(art!.features!.notches);
    }
    const proof = await checkGradedCuts(exported);
    const deltas = proof
      .outlines!.filter((r) => r.size === 'L' && updated.includes(r.piece))
      .map((r) => {
        const expected = r.sewing!.project!,
          actual = r.sewing!.file!;
        const error = Math.abs(polylineLength(expected, true) - polylineLength(actual, true));
        console.log(r.piece, expected.length, actual.length, 'sewing length error (mm)', error);
        return error;
      });
    expect(deltas).toHaveLength(updated.length);
    expect(Math.max(...deltas)).toBeLessThanOrEqual(0.05);
    expect(proof.checks.filter((c) => c.state === 'required').map((c) => c.label)).toEqual([]);
    expect(proof.outlines).toHaveLength(45);
    const count = proof.outlines!.reduce(
      (sum, r) => sum + (r.artwork?.features?.notches.length ?? 0),
      0,
    );
    expect(count).toBe(120);
    console.log(
      'Reopened DXF after allowance edits',
      proof.outlines!.length,
      'cuts,',
      count,
      'notches',
    );
    console.log('After ZIP, changed stitching in L', updated);
    let next: WorkspacePatternGeometry = saved;
    const ids = ['CLR_3', 'CLR_4'];
    for (const id of ids) {
      const model = readPieceGrading(applyWorkspacePattern(reopened.fixture, next), next, id);
      const change = (mm: number) => ({
        master: 'sewing' as const,
        profile: { defaultMm: mm, edges: [], corners: [] },
      });
      const first = previewAllowance(model, 'L', change(15));
      const second = previewAllowance(first.layer!, 'L', change(12));
      const final = previewAllowance(second.layer!, 'L', change(15));
      const copy = (m: typeof model) => m.fixture.gradeArtwork!.get(id)!.get('L')!;
      const result = copy(final.layer!);
      expect(result).toEqual(copy(first.layer!));
      expect(result.sewing).toEqual(copy(model).sewing);
      const anchors = final.layer!.sheet.anchors;
      expect(anchors.length).toBe(326);
      for (const [i, a] of anchors.entries()) {
        const link = a.links.find((l) => l.size === 'L')!;
        expect(link).toMatchObject({
          source: 'derived',
          exception: true,
          ruleId: model.sheet.anchors[i].links.find((l) => l.size === 'L')!.ruleId,
        });
        expect(link.at).toEqual(final.layer!.rings.get('L')!.outline[link.index]);
      }
      for (const [i, n] of result.features!.notches.entries()) {
        const start = copy(model).features!.notches[i];
        expect(n.seamSourceAt!.x).toBeCloseTo(start.seamSourceAt!.x, 6);
        expect(n.seamSourceAt!.y).toBeCloseTo(start.seamSourceAt!.y, 6);
        expect(Math.hypot(n.at.x - start.at.x, n.at.y - start.at.y)).toBeCloseTo(5, 1);
        expect(n.depthMm).toBe(start.depthMm);
        expect(closestOnPolyline(n.at, final.layer!.rings.get('L')!.outline, true).d).toBeLessThan(
          1e-6,
        );
      }
      next = commitGradeEdit(next, first);
    }

    for (const id of ['SL_R', 'SL_L', 'FP_R']) {
      const front = id === 'FP_R';
      const model = readPieceGrading(applyWorkspacePattern(reopened.fixture, next), next, id);
      const artwork = (m: typeof model) => m.fixture.gradeArtwork!.get(id)!.get('L')!;
      const original = artwork(model);
      const net = original.sewing!;
      const layout = allowanceRuns(net);
      expect(layout.edges.length).toBe(front ? 6 : 4);
      expect(layout.edges.reduce((n, e) => n + e.length, 0)).toBeCloseTo(
        polylineLength(net, true),
        7,
      );
      const { from, to } = layout.edges.find(
        (e) => Math.abs(e.length - (front ? 472.41 : 541.22)) < 0.01,
      )!;
      const change = (mm: number) => ({
        master: 'sewing' as const,
        profile: { defaultMm: 10, edges: mm === 10 ? [] : [{ from, to, mm }], corners: [] },
      });
      const first = previewAllowance(model, 'L', change(15));
      expect(first.allowancePreview).toMatchObject({
        matched: front ? 470 : 482,
        moved: front ? 0 : 3,
        kept: front ? 2 : 0,
      });
      const second = previewAllowance(first.layer!, 'L', change(12));
      const final = previewAllowance(second.layer!, 'L', change(15)).layer!;
      const cut = final.rings.get('L')!.outline;
      expect(cut).toEqual(first.layer!.rings.get('L')!.outline);
      expect(artwork(final)).toEqual(artwork(first.layer!));
      expect(artwork(final).sewing).toEqual(net);
      const links = final.sheet.anchors.map((a) => a.links.find((l) => l.size === 'L')!);
      expect(links.filter((l) => l.source === 'derived' && l.exception)).toHaveLength(
        front ? 2 : 480,
      );
      expect(links.filter((l) => l.source === 'exact')).toHaveLength(front ? 468 : 2);
      for (const [i, l] of links.entries()) {
        const before = model.sheet.anchors[i].links.find((l) => l.size === 'L')!;
        expect(l.index).toBe(before.index);
        expect(l.ruleId).toBe(before.ruleId);
        expect(l.at).toEqual(cut[l.index]);
      }
      for (const [i, n] of artwork(final).features!.notches.entries()) {
        const start = original.features!.notches[i];
        expect(n.seamSourceAt!.x).toBeCloseTo(start.seamSourceAt!.x, 6);
        expect(n.seamSourceAt!.y).toBeCloseTo(start.seamSourceAt!.y, 6);
        expect(Math.hypot(n.at.x - start.at.x, n.at.y - start.at.y)).toBeCloseTo(front ? 0 : 5, 1);
        expect(closestOnPolyline(n.at, cut, true).d).toBeLessThan(1e-6);
      }
      const reset = previewAllowance(final, 'L', change(10)).layer!;
      expect(reset.rings.get('L')!.outline).toEqual(model.rings.get('L')!.outline);
      expect(artwork(reset).features!.notches.map((n) => n.seg)).toEqual(
        original.features!.notches.map((n) => n.seg),
      );
      expect(
        reset.sheet.anchors.every((a) => a.links.find((l) => l.size === 'L')?.source === 'exact'),
      ).toBe(true);
      const narrow = previewAllowance(model, 'L', change(8));
      expect(narrow.allowancePreview?.moved).toBe(front ? 0 : 3);
      if (front) {
        // Put a single test drill in the strip that this reduction would remove.
        const lost = model.rings.get('L')!.outline.find((p, i) => {
          const q = narrow.layer!.rings.get('L')!.outline[i];
          return Math.hypot(p.x - q.x, p.y - q.y) > 1;
        })!;
        const features = original.features!;
        const updated = {
          ...original,
          features: {
            ...features,
            drills: [...features.drills, { ...features.drills[0], at: lost }],
          },
        };
        const map = new Map(model.fixture.gradeArtwork);
        map.set(id, new Map(map.get(id)).set('L', updated));
        const guarded = { ...model, fixture: { ...model.fixture, gradeArtwork: map } };
        expect(() => previewAllowance(guarded, 'L', change(8))).toThrow(/cut through a mark/);
        expect(artwork(model).features!.drills).toHaveLength(6);
      }
      if (!front) {
        const { from, to } = layout.edges.find((e) => Math.abs(e.length - 400.05) < 0.01)!;
        const both = change(15);
        both.profile.edges.push({ from, to, mm: 18 });
        const multi = previewAllowance(final, 'L', both);
        expect(artwork(multi.layer!).features!.notches).toEqual(artwork(final).features!.notches);
        expect(
          multi.layer!.sheet.anchors.filter((a) =>
            a.links.some((l) => l.size === 'L' && l.exception),
          ),
        ).toHaveLength(482);
      }
      next = commitGradeEdit(next, first);
      ids.push(id);
    }
    for (const id of ['FP_R', 'FP_L', 'BP_1']) {
      const model = readPieceGrading(applyWorkspacePattern(reopened.fixture, next), next, id);
      const old = JSON.stringify(next);
      const edit = (mm: number, approval?: NotchApproval) =>
        previewAllowance(
          model,
          'L',
          { master: 'sewing', profile: { defaultMm: mm, edges: [], corners: [] } },
          undefined,
          undefined,
          approval,
        );
      let review: AllowanceNotchDecision;
      try {
        edit(15);
        throw Error('Expected review before transfer');
      } catch (e) {
        if (!(e instanceof AllowanceNotchDecision)) throw e;
        review = e;
      }
      const accepted = new Set(review.questions.map((q) => q.index));
      expect(accepted.size).toBe(id === 'BP_1' ? 1 : 2);
      expect(() => edit(15, { review, accepted: new Set() })).toThrow(AllowanceNotchDecision);
      expect(() => edit(10, { review, accepted })).toThrow(/cut changed/);
      expect(JSON.stringify(next)).toBe(old);
      const changed = edit(15, { review, accepted });
      const result = changed.layer!;
      const art = (m: typeof model) => m.fixture.gradeArtwork!.get(id)!.get('L')!;
      expect(art(result).sewing).toEqual(art(model).sewing);
      for (const q of review.questions) {
        const n = art(result).features!.notches[q.index];
        const src = art(model).features!.notches[q.index];
        expect(n.at).toEqual(q.after);
        expect(n.reviewedStation).toBe(true);
        const allowance = {
          cutPathId: 1,
          sewingPathId: 14,
          cut: [...result.rings.get('L')!.outline],
          sewing: [...art(result).sewing!],
        };
        const ticks = cadTableNotchSegments(n.seg, allowance, true, n.at, n);
        expect(ticks[0].segment[0].x).toBeCloseTo(q.station.x, 6);
        expect(ticks[0].segment[0].y).toBeCloseTo(q.station.y, 6);
        expect(ticks[1].segment).toEqual(n.seg);
        expect(n.depthMm).toEqual(src.depthMm);
        expect(n.seamSourceAt).toEqual(src.seamSourceAt);
        expect(Math.hypot(q.nearest.x - q.station.x, q.nearest.y - q.station.y)).toBeGreaterThan(
          0.8,
        );
      }
      const proof = structuredClone(result.sheet.rows.find((r) => r.size === 'L')!.allowance!);
      const mark = proof.notchOrigins![review.questions[0].index];
      mark.reviewed!.nearest.x += 0.1;
      expect(() => resolveAllowance(proof, result.rings.get('L')!.outline)).toThrow(/Notch/);
      expect(() => previewAllowance(result, 'L', { master: 'cut', mm: 8 })).toThrow(/original cut/);
      const frozen = previewAllowance(result, 'L', { master: 'independent' });
      expect(art(frozen.layer!)).toEqual(art(result));
      const back = previewAllowance(result, 'L', {
        master: 'sewing',
        profile: { defaultMm: 10, edges: [], corners: [] },
      });
      expect(art(back.layer!).features!.notches).toEqual(
        restored.gradeArtwork!.get(id)!.get('L')!.features!.notches,
      );
      next = commitGradeEdit(next, changed);
      if (!ids.includes(id)) ids.push(id);
      console.log(
        id,
        'confirmed',
        accepted.size,
        'of',
        art(result).features!.notches.length,
        'notches at original stitching stations',
      );
    }
    const moved = applyWorkspacePattern(reopened.fixture, next);
    const zip = await archiveOf(moved, next, reopened.source);
    const decoded = await readShirtPatternSource(zip.document, 'M');
    const data = zip.editable.geometry;
    const again = applyWorkspacePattern(decoded.fixture, data);
    for (const id of ids) {
      expect(again.gradeArtwork!.get(id)).toEqual(moved.gradeArtwork!.get(id));
      expect(again.gradeContours.get(id)).toEqual(moved.gradeContours.get(id));
      expect(readPieceGrading(again, data, id).stale.size).toBe(0);
      for (const size of ['XS', 'S', 'M', 'XL'])
        expect(again.gradeArtwork!.get(id)!.get(size)).toEqual(
          restored.gradeArtwork!.get(id)!.get(size),
        );
    }
    const dxf = makeShirtGradedDxf(again, decoded.source, again.sizeOptions, data)!;
    const checked = await checkGradedCuts(dxf);
    expect(checked.checks.filter((c) => c.state === 'required').map((c) => c.label)).toEqual([]);
    expect(
      checked.checks.filter(
        (c) => c.state === 'review' && c.label.includes('confirmed stitching positions'),
      ),
    ).toHaveLength(3);
    expect(checked.outlines).toHaveLength(45);
    expect(
      checked.outlines!.reduce((n, r) => n + (r.artwork?.features?.notches.length ?? 0), 0),
    ).toBe(120);
    for (const id of ids) {
      const row = checked.outlines!.find((r) => r.size === 'L' && r.piece === id)!;
      const strokes = row.artwork!.features!.notches;
      expect(strokes.length).toBe(
        id.startsWith('CLR') ? 5 : id.startsWith('FP') ? 2 : id === 'BP_1' ? 4 : 3,
      );
      const { dx, dy } = dxf.offsets[id];
      for (const n of again.gradeArtwork!.get(id)!.get('L')!.features!.notches) {
        expect(
          strokes.some((m) => Math.hypot(m.at.x - n.at.x - dx, m.at.y - n.at.y - dy) < 0.05),
        ).toBe(true);
      }
    }
    const pair = await checkRulePackage(checked, 'M', {
      rules: files.rul,
      sheets: new Map(data.grading!.sheets.map((sheet) => [sheet.pieceId, sheet])),
    });
    expect(
      pair.checks.filter(
        (c) => c.state === 'review' && c.label.includes('confirmed stitching positions'),
      ),
    ).toHaveLength(3);
    expect(pair.archive?.blob.size).toBeGreaterThan(0);
    const audit = pair.ruleComparison!;
    const stats = new Map<string, number>();
    for (const point of audit.points) {
      const key = point.piece + ' ' + point.status;
      stats.set(key, (stats.get(key) ?? 0) + 1);
    }
    expect(audit.uncertain).toBe(0);
    expect(audit.checked).toBe(3116);
    expect(audit.checked).toBe(data.grading!.sheets.reduce((sum, s) => sum + s.anchors.length, 0));
    expect(pair.checks.some((c) => c.id === 'rule-points')).toBe(false);
    console.log('Reopened RUL point assignments', Object.fromEntries(stats));
    expect(pair.outlines).toHaveLength(45);
    expect(pair.outlines!.flatMap((r) => r.issues)).toEqual([]);
    expect(pair.outlines!.reduce((n, r) => n + (r.artwork?.features?.notches.length ?? 0), 0)).toBe(
      120,
    );
    const errors = pair
      .outlines!.filter((r) => r.sewing?.project)
      .map((r) =>
        Math.abs(polylineLength(r.sewing!.project!, true) - polylineLength(r.sewing!.file!, true)),
      );
    expect(Math.max(...errors)).toBeLessThanOrEqual(0.05);
    console.log(
      'Reopened DXF + RUL: 45 cuts, 120 notches, maximum stitching length error (mm)',
      Math.max(...errors),
      pair.checks.filter((row) => row.id.startsWith('rule')),
    );
    console.log(
      'ZIP + DXF: 45 cuts, 120 notches, 10 moved on collars and 6 on sleeve caps, fixed sewing stations and five manually confirmed stations on fronts and back.',
    );
  },
  240000,
);
