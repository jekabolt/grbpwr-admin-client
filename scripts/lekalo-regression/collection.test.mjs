import { checkProduction } from '../../src/components/managers/lekalo/production-check';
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
import { applyShirtDrawnMarks } from '../../src/components/managers/lekalo/pattern-marks';
import { applyShirtDarts } from '../../src/components/managers/lekalo/darts';
import { applyShirtElastic } from '../../src/components/managers/lekalo/elastic';
import { finishingCutOutlines } from '../../src/components/managers/lekalo/seam-finish';
import { applyShirtCustomSeams } from '../../src/components/managers/lekalo/sewing';
import {
  pairEdit,
  pairOptions,
  pairNotches,
  checkPairTransaction,
} from '../../src/components/managers/lekalo/production-pair';
import { syncSymmetryEdits } from '../../src/components/managers/lekalo/symmetry';
import { equalizeShirtLockedSeams } from '../../src/components/managers/lekalo/seam-length-locks';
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
function productionDrawing(base, archive, edits = archive.editable.edits) {
  const marks = archive.project.patternMarks ?? [];
  const sewn = applyShirtCustomSeams(applyShirtPieceEdits(base, edits), archive.editable.seams);
  const marked = applyShirtDrawnMarks(sewn, marks);
  const fastened = applyShirtFasteners(marked, archive.project.fasteners ?? []);
  const darted = applyShirtDarts(fastened, archive.project.darts ?? []);
  const plain = applyShirtElastic(darted, marks, archive.project.elastic ?? []);
  return plain.seams.some(({ finish }) => finish?.allowances === 'preset')
    ? { ...plain, finishingCuts: finishingCutOutlines(plain) }
    : plain;
}

// Independent proposals on in-memory copies. A trial width is never a
// production decision. Invalid or protected proposals must not mutate input.
async function exercisePairs(base, drawing, edits, draw, r, source, archive) {
  if (!process.env.LEKALO_PAIRS) return;
  const rows = (r.pairs = []);
  const snapshot = (f) =>
    shirtPatternWriteJob(f, source).pieces.map(({ identity, sizes: [s] }) => [
      identity,
      s.seam,
      s.cut,
      s.notches,
      s.internal,
      s.grain,
      s.drills,
    ]);
  const original = JSON.stringify(snapshot(drawing));
  let saved = false;
  for (const piece of base.pieces) {
    const id = piece.pieceId;
    const prev = edits[id] ?? {
      name: base.pieceDisplayNames.get(id) ?? id,
      ...shirtPieceDimensions(piece),
      moves: [],
    };
    const options = pairOptions(base, drawing, id, prev);
    const marks = pairNotches(options.layers);
    const row = {
      id,
      notches: marks.length,
      off: marks.filter((n) => n.off).length,
      bound: marks.filter((n) => n.station).length,
      trials: [],
    };
    rows.push(row);
    if (archive && row.off) throw Error('ZIP notch off production edge ' + id);
    if (!options.layers.pendingCut && options.layers.seam) {
      row.existing = true;
      continue;
    }
    for (const mode of options.modes) {
      const trial = { mode };
      row.trials.push(trial);
      function propose(mm) {
        const choice = { mode, mm };
        const patch = pairEdit(base, drawing, id, prev, choice);
        const requested = { ...edits, [id]: patch };
        const links = archive?.editable.geometry.symmetryLinks ?? [];
        const linked = syncSymmetryEdits(base, links, edits, requested, id);
        const locked = equalizeShirtLockedSeams(base, linked, archive?.editable.seams ?? [], id);
        const next = syncSymmetryEdits(base, links, linked, locked);
        const preview = draw(next);
        checkPairTransaction(base, drawing, preview, edits, next, id, choice);
        return { next, preview };
      }
      let next, preview;
      try {
        ({ next, preview } = propose(mode === 'zero' ? 0 : 7.5));
      } catch (e) {
        trial.held = String(e).slice(0, 170);
        if (
          !/allowance|width|outline|stitch line/i.test(trial.held) ||
          /would slide/.test(trial.held)
        )
          throw e;
        if (mode !== 'zero') {
          for (const mm of [5, 3, 1]) {
            try {
              propose(mm);
              trial.alternative = mm;
              break;
            } catch (reason) {
              if (!/allowance|width|outline|stitch line/i.test(String(reason))) throw reason;
            }
          }
        }
        continue;
      }
      equal(ids(preview), ids(drawing), 'Pair changed piece IDs');
      equal(preview.sizeOptions, drawing.sizeOptions, 'Pair changed sizes');
      equal(preview.gradeContours, drawing.gradeContours, 'Pair changed grading source');
      equal(
        preview.seams.map((s) => s.id),
        drawing.seams.map((s) => s.id),
        'Pair changed seam IDs',
      );
      if (mode === 'outside' && marks.length) {
        const after = pairOptions(base, preview, id, next[id]);
        const anchors = pairNotches(after.layers, options.layers);
        trial.notches = anchors.length;
        trial.maxTravel = Math.max(
          ...anchors.map((n) => (n.moved ? Math.hypot(n.moved.x - n.at.x, n.moved.y - n.at.y) : 0)),
        );
      }
      trial.valid = true;
      if (!saved && mode !== 'zero') {
        saved = true;
        const checked = await checkProduction(preview, source);
        trial.production = checked.issue?.code ?? checked.status;
        check(trial.production !== 'readback', 'Pair edit caused a DXF readback failure');
        if (archive) {
          const output = await makeShirtProjectDownload(preview, source, {
            ...archive.project,
            gradingRules: archive.document.rul,
            artwork: new Map(
              archive.artwork.map((item) => [item.pieceId, { ...item, bytes: item.blob }]),
            ),
            editable: { ...archive.editable, edits: next },
          });
          const copy = await readShirtProjectArchive(new File([output.blob], 'paired.zip'));
          equal(copy.project.gradingRules, archive.project.gradingRules, 'Pair changed ZIP rules');
          const reopened = await loadArchive(copy);
          const restored = productionDrawing(reopened.base, copy);
          equal(json(copy.editable.edits), json(next), 'Missing allowance after save');
          equal(json(copy.editable.seams), json(archive.editable.seams), 'Lost links on save');
          equal(json(snapshot(restored)), json(snapshot(preview)), 'Pair changed in ZIP');
          trial.reopened = true;
        }
      }
    }
  }
  equal(JSON.stringify(snapshot(drawing)), original, 'Preview mutated production geometry');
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
    gradingRules: a.document.rul,
    artwork,
    editable: { ...a.editable, edits },
  });
  const b = await readShirtProjectArchive(new File([output.blob], 'roundtrip.zip'));
  equal(b.project.gradingRules, a.project.gradingRules, 'ZIP grading rules changed');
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
  // A working ZIP and a manufacturable file have distinct outcomes. In a
  // native one-size draft there is no import catalogue to compare against.
  if (!changes.length) {
    // The archive stores authored marks separately. Rebuild the same
    // operational layers, in the same order, as the workbench before writing.
    const drawing = productionDrawing(reopened.base, b);
    await exercisePairs(
      reopened.base,
      drawing,
      b.editable.edits,
      (next) => productionDrawing(reopened.base, b, next),
      r,
      reopened.source,
      b,
    );
    const checked = await checkProduction(drawing, reopened.source);
    r.archiveTarget = checked.issue?.pieceId;
    r.archiveDxf = checked.issue?.code ?? checked.status;
    if (reopened.source.draft && !reopened.fixture.gradeContours.size)
      check(r.archiveDxf !== 'size', 'Native pieces compared to an empty import catalogue');
    if (checked.issue)
      check(
        checked.issue.size && ids(reopened.fixture).includes(checked.issue.pieceId),
        'Missing production target on re-opened ZIP',
      );
  }
  r.stage = 'saved';
}
async function dxf(file, rul, r) {
  r.stage = 'import';
  const { fixture: f, source } = await readShirtPatternSource({ file, rul });
  r.stage = 'inspect';
  Object.assign(r, stats(f));
  r.appliedRul = !!source.appliedRul;
  await exercisePairs(f, f, {}, (next) => applyShirtPieceEdits(f, next), r, source);
  const readiness = await checkProduction(f, source);
  r.preflight = readiness.status;
  if (readiness.status === 'blocked') {
    const { code, pieceId, size, mark } = readiness.issue;
    const pairs = readiness.issue.gradePairs;
    r.issue = { code, pieceId, size, mark, pairs };
    if (pairs) {
      check(pairs.length && pairs[0].size === size, 'Inconsistent primary grading target');
      const rings = f.gradeContours.get(pieceId);
      for (const pair of pairs) {
        check(
          pair.peer !== pair.size && rings?.has(pair.peer) && rings?.has(pair.size),
          'Comparison needs two actual outlines for the same piece',
        );
      }
    }
    const target =
      size === f.projection.sizeToken
        ? f
        : size && (await readShirtPatternSource({ file, rul }, size)).fixture;
    check(
      target?.projection.sizeToken === size && target?.pieces.some((p) => p.pieceId === pieceId),
      'Production issue cannot be opened on its piece and size',
    );
    if (code === 'notch') check(!!mark, 'Missing mark identifier');
  }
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
      if (
        process.env.LEKALO_PAIRS &&
        r.pairs &&
        r.error &&
        !['roundtrip', 'export'].includes(r.stage)
      )
        failures.push([id, 'Pair integrity', r.error.slice(0, 120)]);
      if (process.env.LEKALO_PAIRS && r.archiveDxf === 'readback')
        failures.push([id, 'Reopened ZIP no longer matches DXF']);
      r.change = compare(r, baseline[id]);
      r.before = before[id]?.[0];
      if (!['stable', 'improved', 'new'].includes(r.change))
        failures.push([id, r.change, r.error?.slice(0, 100)]);
      if (r.preflight && r.stage === 'inspect')
        failures.push([id, 'Missing production issue target']);
      if (r.preflight && (r.preflight === 'passed') !== (r.stage === 'roundtrip'))
        failures.push([id, 'Production check disagrees with export']);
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
