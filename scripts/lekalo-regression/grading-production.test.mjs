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
import { saveGradeSheet } from '../../src/components/managers/lekalo/grading/document';
import {
  checkProduction,
  defaultProduction,
} from '../../src/components/managers/lekalo/production-check';
import { prepareCardDxf, verifyCardDxf } from '../../src/components/managers/lekalo/export-pattern';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
} from '../../src/components/managers/lekalo/export-project';

it.runIf(!!process.env.LEKALO_COLLECTION)(
  'keeps the derived sewing guide on the graded interlining when moving from M/L to L/XL',
  async () => {
    const manifest = JSON.parse(read(process.env.LEKALO_MANIFEST ?? 'test-results/20d/in.json'));
    const item = manifest.find((row) => row.id === '43ddab60b7e95f');
    const file = new File([read(item.path)], item.name);
    const { fixture, source } = await readShirtPatternSource({ file }, 'M');
    const id = 'SL_R';
    let geometry = { pieces: [], removed: [] };
    const model = () => readPieceGrading(applyWorkspacePattern(fixture, geometry), geometry, id);
    for (const point of ['P1', 'P2']) {
      for (const size of ['M', 'L']) {
        const current = model();
        const ring = current.rings.get(size).outline;
        const tip = (point === 'P1' ? Math.min : Math.max)(...ring.map((p) => p.x));
        const index = ring.findIndex((p) => p.x === tip);
        geometry = saveGradeSheet(geometry, bindGradePoint(current, size, index, point));
      }
    }
    const compare = async () => {
      const f = applyWorkspacePattern(fixture, geometry);
      return checkProduction(f, source, { ...defaultProduction(f), geometry });
    };
    expect((await compare()).issue).toMatchObject({ code: 'G8-monotone', size: 'L' });
    const before = model();
    geometry = commitGradeEdit(
      geometry,
      // The last binding in the DXF workflow is the right tip, P2.
      previewGradeEdit(before, 'P2', { size: 'L', mode: 'base', scope: 'only', value: { x: 1 } }),
    );
    expect(model().rings.get('M').outline).toEqual(before.rings.get('M').outline);
    expect(model().rings.get('L').outline).not.toEqual(before.rings.get('L').outline);
    expect((await compare()).issue).toMatchObject({
      code: 'G8-monotone',
      size: 'XL',
      gradePairs: expect.arrayContaining([expect.objectContaining({ size: 'XL', peer: 'L' })]),
    });
  },
  90000,
);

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
