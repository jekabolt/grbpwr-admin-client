import { it, expect } from 'vitest';
import { readFileSync as read } from 'node:fs';
import { basename } from 'node:path';
import { readShirtPatternSource } from '../../src/components/managers/lekalo/pattern-source';
import {
  readPieceGrading,
  commitGradeEdit,
  pointValues,
  previewGradeEdit,
} from '../../src/components/managers/lekalo/grading/operations';
import { applyWorkspacePattern } from '../../src/components/managers/lekalo/workspace-pieces';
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
