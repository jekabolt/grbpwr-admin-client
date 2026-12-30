import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { readShirtPatternSource } from '../pattern-source';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from '../workspace-pieces';
import { makeShirtGradedCutsDxf, makeShirtGradedDxf } from '../export-pattern';
import { checkRulePackage } from './exchange-rules';
import { addGradeCopies, readPieceGrading } from './operations';
import { checkGradedCuts } from './cut-check';
import { configureHeights, addHeightCell } from './height-series';

it('reads back the shirt with a second sleeve size and identifies pieces missing that size', async () => {
  const name = 'allsizes-l-m-s-xl-xs.dxf';
  const file = new File([Uint8Array.from(await readFile('public/lekalo/sample/' + name))], name);
  const { fixture, source } = await readShirtPatternSource({ file }, 'M');
  const state: WorkspacePatternGeometry = { removed: [], pieces: [] };
  const id = 'SL_R';
  const model = readPieceGrading(fixture, state, id);
  const sheet = addGradeCopies(state, model, ['M', 'L1']);
  const graded = applyWorkspacePattern(fixture, sheet);
  const archive = makeShirtGradedCutsDxf(graded, source, ['M', 'L1'])!;
  const check = await checkGradedCuts(archive);
  expect(check.checks.filter((c) => c.state === 'required')).toEqual([]);
  expect(check.file?.blob).toBe(archive.blob);
  expect(check.checks.find((c) => c.id === 'cuts:' + id)?.label).toMatch(/2 \/ 2/);
  expect(check.checks.some((c) => c.id === 'missing:FP_R' && c.state === 'review')).toBe(true);
  expect(check.checks.some((c) => c.id === 'missing:SL_R')).toBe(false);
  const withMarks = makeShirtGradedDxf(graded, source, ['M', 'L1'], sheet)!;
  const marked = await checkGradedCuts(withMarks);
  expect(marked.checks.filter((c) => c.state === 'required').map((c) => c.label)).toEqual([]);
  expect(marked.file?.blob).toBe(withMarks.blob);
  const proof = marked.outlines!.find((o) => o.piece === id && o.size === 'M')!;
  expect(proof.sewing?.distance?.within).toBe(true);
  const damaged = structuredClone(withMarks.pieces);
  const base = damaged.find((p) => p.identity === id)!.sizes.find((s) => s.sizeToken === 'M')!;
  base.seam = base.seam!.map((p) => ({ ...p, x: p.x + 1 }));
  const rejected = await checkGradedCuts({ ...withMarks, pieces: damaged });
  expect(rejected.file).toBeUndefined();
  const issue = rejected.outlines!.find((o) => o.piece === id && o.size === 'M')!;
  expect(issue.sewing?.distance?.max).toBeCloseTo(1, 3);
  expect(issue.cut.distance?.within).toBe(true);
  expect(issue.issues.join(' ')).toContain('sewing line');
  await expect(checkRulePackage(marked, 'M')).rejects.toThrow();
  const registered = configureHeights(readPieceGrading(graded, sheet, id), 170, [170, 176, 182]);
  const { state: withHeight, key } = addHeightCell(
    readPieceGrading(applyWorkspacePattern(fixture, registered), registered, id),
    'M',
    176,
  );
  const heightFile = makeShirtGradedDxf(
    applyWorkspacePattern(fixture, withHeight),
    source,
    ['M', 'L1', key],
    withHeight,
  )!;
  expect(heightFile.tokens).toContain(key);
  expect(heightFile.tokens).not.toContain('MH182');
  const heightCheck = await checkGradedCuts(heightFile);
  expect(heightCheck.checks.filter((c) => c.state === 'required').map((c) => c.label)).toEqual([]);
}, 60000);
