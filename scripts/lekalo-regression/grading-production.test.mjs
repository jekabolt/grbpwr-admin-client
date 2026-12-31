import { it, expect } from 'vitest';
import { readFileSync as read } from 'node:fs';
import { basename } from 'node:path';
import { readShirtPatternSource } from '../../src/components/managers/lekalo/pattern-source';
import {
  bindGradePoint,
  readPieceGrading,
  commitGradeEdit,
  pointValues,
  previewGradeEdit,
} from '../../src/components/managers/lekalo/grading/operations';
import { applyWorkspacePattern } from '../../src/components/managers/lekalo/workspace-pieces';
import { projectFittingGrade } from '../../src/components/managers/lekalo/grading/fitting';
import { saveGradeSheet } from '../../src/components/managers/lekalo/grading/document';
import { defaultProduction } from '../../src/components/managers/lekalo/production-check';
import { prepareCardDxf, verifyCardDxf } from '../../src/components/managers/lekalo/export-pattern';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
} from '../../src/components/managers/lekalo/export-project';

it.runIf(!!process.env.LEKALO_COLLECTION)(
  'edits one dense shirt size, protects locked ranks and reproduces the release after ZIP restore',
  async () => {
    const manifest = JSON.parse(
      read(process.env.LEKALO_MANIFEST ?? 'test-results/20d/in.json', 'utf8'),
    );
    const item = manifest.find((row) => row.id === 'd062c8044483c4-4a94ce85e9');
    const file = (path) => new File([read(path)], basename(path));
    const rul = file(item.rul);
    const { fixture, source } = await readShirtPatternSource({ file: file(item.path), rul }, 'M');
    const id = 'SL_R';
    const empty = { pieces: [], removed: [] };
    const model = readPieceGrading(fixture, empty, id);
    const point = model.sheet.anchors.find((anchor) => pointValues(model, anchor.id).has('L')).id;
    const offset = pointValues(model, point).get('L');
    const request = { size: 'L', mode: 'base', scope: 'only', value: { x: offset.x + 0.25 } };
    const locked = saveGradeSheet(empty, {
      ...model.sheet,
      locked: [...new Set([...model.sheet.locked, 'L'])],
    });
    expect(() => previewGradeEdit(readPieceGrading(fixture, locked, id), point, request)).toThrow();
    const geometry = commitGradeEdit(empty, previewGradeEdit(model, point, request));
    const release = async (raw, input, state) => {
      const f = applyWorkspacePattern(raw, state);
      const prepared = await prepareCardDxf(f, input, {
        ...defaultProduction(f),
        geometry: state,
        explainIncomplete: true,
      });
      expect(prepared).toBeTruthy();
      prepared.assertCurrent();
      return prepared.input;
    };
    const before = await release(fixture, source, empty);
    const after = await release(fixture, source, geometry);
    const sleeve = (job) => job.pieces.find((p) => p.identity === id).sizes;
    const edits = sleeve(after.job).filter(
      (s, i) => JSON.stringify(s.cut) !== JSON.stringify(sleeve(before.job)[i].cut),
    );
    expect(edits.map((e) => e.sizeToken)).toEqual(['L']);
    expect(sleeve(after.job).map((s) => s.sizeToken)).toEqual(['XS', 'S', 'M', 'L', 'XL']);
    expect(after.job.pieces.filter((p) => p.identity !== id)).toEqual(
      before.job.pieces.filter((p) => p.identity !== id),
    );
    const edited = applyWorkspacePattern(fixture, geometry);
    const { blob } = await makeShirtProjectDownload(edited, source, {
      placements: edited.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
        pieceId,
        sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0],
        translationM: positionM,
        rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
      })),
      gradingRules: rul,
      editable: { geometry, edits: {}, seams: [] },
    });
    const saved = await readShirtProjectArchive(new File([blob], 'graded.zip'));
    const reopened = await readShirtPatternSource(saved.document, 'M');
    const again = await release(reopened.fixture, reopened.source, saved.editable.geometry);
    expect(sleeve(again.job)).toEqual(sleeve(after.job));
    const validate = async (input) => {
      try {
        await verifyCardDxf(input);
        return 'passed';
      } catch (e) {
        if (!e.issue) throw e;
        return [e.issue.code, e.issue.size, e.issue.pieceId];
      }
    };
    const verdict = await validate(after);
    expect(verdict).toBe('passed');
    expect(await validate(again)).toEqual(verdict);
    console.log('Only L changed, separate sizes, re-opened DXF check', verdict);
  },
  180000,
);

it.runIf(!!process.env.LEKALO_COLLECTION)(
  'moves an identical native stitch with the graded cut and leaves an independent stitch alone',
  async () => {
    const manifest = JSON.parse(
      read(process.env.LEKALO_MANIFEST ?? 'test-results/20d/in.json', 'utf8'),
    );
    const item = manifest.find((row) => row.id === '43ddab60b7e95f');
    const file = new File([read(item.path)], item.name);
    const { fixture, source } = await readShirtPatternSource({ file }, 'M');
    const id = 'SL_R';
    let geometry = { pieces: [], removed: [] };
    for (const point of ['P1', 'P2']) {
      for (const size of ['M', 'L']) {
        const model = readPieceGrading(fixture, geometry, id);
        const ring = model.rings.get(size).outline;
        const index = ring.reduce(
          (best, p, i) => ((point === 'P2' ? p.x > ring[best].x : p.x < ring[best].x) ? i : best),
          0,
        );
        geometry = saveGradeSheet(geometry, bindGradePoint(model, size, index, point));
      }
    }
    const model = readPieceGrading(fixture, geometry, id);
    geometry = commitGradeEdit(
      geometry,
      previewGradeEdit(model, 'P2', { size: 'L', mode: 'base', scope: 'only', value: { x: 1 } }),
    );
    const { fixture: raw } = await readShirtPatternSource({ file }, 'L');
    const origin = { base: 'M', geometry };
    const contour = (f, role) =>
      f.tableProjection.pieces.find((p) => p.pieceId === id).contours.find((c) => c.role === role);
    const stitch = (f) => contour(f, 'sewing-boundary')?.vertices;
    const points = (v) => v.map((p) => p.pointMm);
    const cut = (f) => points(contour(f, 'cut-boundary').vertices);
    const ids = (v) => v.map((p) => p.vertexId);
    expect(points(stitch(raw))).toEqual(cut(raw));
    const fitted = projectFittingGrade(raw, origin);
    expect(cut(fitted)).not.toEqual(cut(raw));
    expect(points(stitch(fitted))).toEqual(cut(fitted));
    expect(ids(stitch(fitted))).toEqual(ids(stitch(raw)));
    expect(fitted.confirmedZero?.has(id)).toBeFalsy();

    const edited = applyWorkspacePattern(fixture, geometry);
    const ready = await prepareCardDxf(edited, source, {
      ...defaultProduction(edited),
      geometry,
      explainIncomplete: true,
    });
    await expect(verifyCardDxf(ready.input)).rejects.toMatchObject({
      issue: { pieceId: id, code: 'G8-monotone', size: 'XL' },
    });

    const separate = structuredClone(raw.tableProjection);
    const withSeam = { ...raw, tableProjection: separate };
    const p = stitch(withSeam)[0].pointMm;
    stitch(withSeam)[0].pointMm = { ...p, x: p.x + 0.001 };
    const previous = structuredClone(stitch(withSeam));
    expect(stitch(projectFittingGrade(withSeam, origin))).toEqual(previous);
    const piece = separate.pieces.find((p) => p.pieceId === id);
    piece.contours = piece.contours.filter((c) => c.role !== 'sewing-boundary');
    expect(stitch(projectFittingGrade(withSeam, origin))).toBeUndefined();
  },
  120000,
);
