import { FlatDrawingIssue } from '../../src/components/managers/lekalo/loose-pattern';
import { compare, expectation } from './compare.mjs';
import { it } from 'vitest';
import { readFileSync, appendFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { basename } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import {
  readShirtProjectArchive,
  makeShirtProjectDownload,
} from '../../src/components/managers/lekalo/export-project';
import { readShirtPatternSource } from '../../src/components/managers/lekalo/pattern-source';
import {
  isShirtDraftProject,
  readShirtDraftProject,
} from '../../src/components/managers/lekalo/draft-project';
import { archiveOutlineChanges } from '../../src/components/managers/lekalo/archive-outlines';
import { applyWorkspacePattern } from '../../src/components/managers/lekalo/workspace-pieces';
import {
  applyShirtPieceEdits,
  shirtPieceDimensions,
} from '../../src/components/managers/lekalo/piece-edits';
import { applyShirtFasteners } from '../../src/components/managers/lekalo/fasteners';
import { applyShirtCustomSeams } from '../../src/components/managers/lekalo/sewing';
import { inspectPattern, sameCut } from '../../src/components/managers/lekalo/studio-check';
import {
  makeShirtCardPatternDxf,
  shirtPatternWriteJob,
} from '../../src/components/managers/lekalo/export-pattern';
import before from './before-20e.json';

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const check = (condition, message) => {
  if (!condition) throw Error(message);
};
const equal = (a, b, message) => check(isDeepStrictEqual(a, b), message);
const json = (value) => JSON.parse(JSON.stringify(value ?? null));
const ids = (f) => f.pieces.map((p) => p.pieceId).sort();
function stats(f) {
  const report = inspectPattern({ candidate: f }, new Set(), { unit: 'mm', limit: 3 });
  const reasons = report
    .filter((r) => r.level === 'blocked')
    .map(({ id, title, why }) => [id, title, why]);
  return {
    reasons,
    pieces: f.pieces.length,
    seams: f.seams.length,
    size: f.projection.sizeToken,
    range: f.sizeOptions,
    blocked: reasons.length,
    review: report.filter((r) => r.level === 'check').length,
  };
}
async function loadArchive(a) {
  const d = a.document;
  const { fixture, source } = isShirtDraftProject(d)
    ? await readShirtDraftProject(d)
    : await readShirtPatternSource(d, d.size);
  const base = applyWorkspacePattern(fixture, a.editable.geometry);
  const edit = (edits) =>
    applyShirtFasteners(
      applyShirtCustomSeams(applyShirtPieceEdits(base, edits), a.editable.seams),
      a.project.fasteners ?? [],
    );
  return { base, source, edit, fixture: edit(a.editable.edits) };
}
async function project(file, r) {
  r.stage = 'archive';
  const a = await readShirtProjectArchive(file);
  const { base, source, edit, fixture } = await loadArchive(a);
  equal(ids(fixture), ids(a.project), 'Archive piece IDs changed');
  Object.assign(r, stats(fixture));
  const changes = archiveOutlineChanges(a.project, fixture);
  if (changes.length) {
    const dims = (o) => +o.width.toFixed(2) + ' × ' + +o.height.toFixed(2) + ' mm';
    r.outlineChanges = changes.map(
      ({ name, saved, editable }) => name + ' · ' + dims(saved) + ' → ' + dims(editable),
    );
  }
  r.stage = 'opened';
  const p = base.pieces[0],
    k = p.pieceId;
  const old = a.editable.edits[k] ?? {
    name: base.pieceDisplayNames.get(k) ?? k,
    ...shirtPieceDimensions(p),
    moves: [],
  };
  const cutQuantity = old.cutQuantity === 2 ? 3 : 2;
  const edits = { ...a.editable.edits, [k]: { ...old, cutQuantity } };
  const changed = edit(edits);
  const artwork = new Map(a.artwork.map((item) => [item.pieceId, { ...item, bytes: item.blob }]));
  const output = await makeShirtProjectDownload(changed, source, {
    ...a.project,
    artwork,
    editable: { ...a.editable, edits },
  });
  const b = await readShirtProjectArchive(new File([output.blob], 'roundtrip.zip'));
  const reopened = await loadArchive(b);
  equal(
    archiveOutlineChanges(b.project, reopened.fixture),
    [],
    'Saved ZIP no longer matches editable outlines',
  );
  equal(ids(fixture), ids(reopened.fixture), 'ZIP piece IDs changed');
  equal(json(b.editable.edits), json(edits), 'ZIP edits changed');
  equal(json(a.editable.seams), json(b.editable.seams), 'ZIP seam bindings changed');
  equal(json(a.editable.geometry), json(b.editable.geometry), 'ZIP workspace geometry changed');
  for (const key of [
    'patternMarks',
    'edgeHolds',
    'edgeFinishes',
    'fabrics',
    'arrangement',
    'fasteners',
    'darts',
    'pointsOfMeasure',
  ]) {
    equal(json(a.project[key] ?? []), json(b.project[key] ?? []), 'ZIP changed ' + key);
  }
  const layers = (f, s) =>
    shirtPatternWriteJob(f, s).pieces.map(({ identity, sizes }) => [
      identity,
      sizes[0].cut,
      sizes[0].seam,
      sizes[0].notches,
    ]);
  equal(
    layers(fixture, source),
    layers(reopened.fixture, reopened.source),
    'ZIP geometry changed on quantity edit',
  );
  r.stage = 'saved';
}
async function dxf(file, rul, r) {
  r.stage = 'import';
  const { fixture: f, source } = await readShirtPatternSource({ file, rul });
  r.stage = 'inspect';
  Object.assign(r, stats(f));
  r.appliedRul = !!source.appliedRul;
  r.stage = 'export';
  const job = shirtPatternWriteJob(f, source);
  const out = await makeShirtCardPatternDxf(f, source, {
    fileName: 'qa.dxf',
    scope: job.scope,
    techCardId: 271,
    explainIncomplete: true,
  });
  check(out, 'Missing output');
  r.stage = 'reopen';
  const { fixture: after, source: src } = await readShirtPatternSource(
    { file: new File([out.blob], out.fileName) },
    f.projection.sizeToken,
  );
  equal(ids(f), ids(after), 'Piece identity mismatch');
  equal([...f.sizeOptions].sort(), [...after.sizeOptions].sort(), 'Size mismatch');
  equal(f.projection.sizeToken, after.projection.sizeToken, 'Active size changed');
  const saved = shirtPatternWriteJob(after, src);
  for (const p of job.pieces) {
    const piece = saved.pieces.find((v) => v.identity === p.identity);
    const a = p.sizes[0],
      b = piece.sizes[0];
    const delta = (axis) =>
      Math.min(...a.cut.map((q) => q[axis])) - Math.min(...b.cut.map((q) => q[axis]));
    const dx = delta('x'),
      dy = delta('y');
    const align = ({ x, y }) => ({ x: x + dx, y: y + dy });
    for (const key of ['cut', 'seam']) {
      check(
        !!a[key] === !!b[key] && (!a[key] || sameCut(a[key], b[key].map(align))),
        p.identity + ' changed ' + key,
      );
    }
    for (const key of ['notches', 'drills'])
      equal(a[key].length, b[key].length, p.identity + ' changed ' + key);
  }
  r.stage = 'roundtrip';
}
it.runIf(!!process.env.LEKALO_COLLECTION)(
  'exercises the private pattern collection',
  async () => {
    const manifest = JSON.parse(
      readFileSync(process.env.LEKALO_MANIFEST || 'test-results/20d/in.json', 'utf8'),
    );
    const baselinePath = process.env.LEKALO_BASELINE || 'scripts/lekalo-regression/accepted.json';
    const baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
    const folder = process.env.LEKALO_REPORT || 'test-results/20e/review';
    mkdirSync(folder, { recursive: true });
    const dest = folder + '/results.jsonl';
    writeFileSync(dest, '');
    const seen = new Set(),
      failures = [],
      totals = {},
      candidate = {};
    for (const item of manifest) {
      const { name, id, path, rul } = item;
      const r = { id, name, stage: 'read' };
      try {
        check(!seen.has(id), 'Duplicate case');
        seen.add(id);
        const bytes = readFileSync(path),
          rules = rul ? readFileSync(rul) : null;
        const hash = sha(bytes).slice(0, 14) + (rules ? '-' + sha(rules).slice(0, 10) : '');
        equal(hash, id, 'Source changed');
        const file = new File([bytes], name);
        if (/\.zip$/i.test(path)) await project(file, r);
        else await dxf(file, rules ? new File([rules], basename(rul)) : undefined, r);
      } catch (e) {
        if (e instanceof FlatDrawingIssue) r.previewOnly = true;
        r.error = String(e).slice(0, 800);
      }
      r.change = compare(r, baseline[id]);
      r.before = before[id]?.[0];
      if (!['stable', 'improved', 'new'].includes(r.change))
        failures.push([id, r.change, r.error?.slice(0, 100)]);
      totals[r.stage] = (totals[r.stage] ?? 0) + 1;
      candidate[id] = expectation(r);
      appendFileSync(dest, JSON.stringify(r) + '\n');
    }
    for (const id of new Set([...Object.keys(before), ...Object.keys(baseline)]))
      if (!seen.has(id)) failures.push([id, 'missing']);
    writeFileSync(folder + '/summary.json', JSON.stringify({ totals, failures }, null, 2));
    writeFileSync(
      folder + '/candidate.json',
      '{\n' +
        Object.keys(candidate)
          .sort()
          .map((key) => '  ' + JSON.stringify(key) + ': ' + JSON.stringify(candidate[key]))
          .join(',\n') +
        '\n}\n',
    );
    console.log(totals, failures.length + ' regressions', dest);
    check(!failures.length, JSON.stringify(failures.slice(0, 8)));
  },
  1800000,
);
