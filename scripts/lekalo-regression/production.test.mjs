import { it, expect, vi } from 'vitest';
import { readFileSync as read, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { classifyMarks, misplacedMarks } from '../../src/components/managers/lekalo/native-marks';
import {
  pairEdit,
  pairOptions,
  pairGauge,
  checkPairChange,
} from '../../src/components/managers/lekalo/production-pair';
import {
  materialMotion,
  stitchStations,
} from '../../src/components/managers/lekalo/contour-stitch';
import { productionLayers } from '../../src/components/managers/lekalo/production-layers';
import { applyShirtDrawnMarks } from '../../src/components/managers/lekalo/pattern-marks';
import { bindStitchNotch } from '../../src/components/managers/lekalo/seam-allowance';
import { closestOnPolyline } from '../../src/lib/pattern-import/write/geom';
import { inspectPattern } from '../../src/components/managers/lekalo/studio-check';
import {
  beginDesk,
  travelDesk,
  restoreDesk,
  draftResult,
} from '../../src/components/managers/lekalo/contour-session';
import {
  tryRepair,
  repairTarget,
  placeOnCut,
} from '../../src/components/managers/lekalo/desk-repair';
import { reviewContour } from '../../src/components/managers/lekalo/contour-review';
import { nativeSample } from './native-sample.mjs';
import { readShirtDraftProject } from '../../src/components/managers/lekalo/draft-project';
import { applyWorkspacePattern } from '../../src/components/managers/lekalo/workspace-pieces';
import { checkProduction } from '../../src/components/managers/lekalo/production-check';
import {
  reviewMarks,
  changeSourceMark,
  checkPlacedMark,
  placedMarkIndex,
} from '../../src/components/managers/lekalo/production-marks';
import { readShirtPatternSource } from '../../src/components/managers/lekalo/pattern-source';
import {
  shirtPatternWriteJob,
  verifyCardDxf,
} from '../../src/components/managers/lekalo/export-pattern';
import {
  makeShirtProjectDownload,
  readShirtProjectArchive,
} from '../../src/components/managers/lekalo/export-project';
import {
  applyShirtPieceEdits,
  shirtPieceDimensions,
  isShirtPieceEdit,
  shirtPieceStorageKey,
} from '../../src/components/managers/lekalo/piece-edits';
import { shirtWorkspaceIdentity } from '../../src/components/managers/lekalo/fixture';

const source = async (marks = true) =>
  readShirtPatternSource({ file: new File([nativeSample({ stitch: true, marks })], 'panel.dxf') });
function decide(base, edits, item, action, at) {
  const piece = base.pieces.find((p) => p.pieceId === item.id);
  const nativeMarks = changeSourceMark(edits, item, { key: item.mark.key, action, at });
  return {
    ...edits,
    [item.id]: {
      name: base.pieceDisplayNames.get(item.id) || item.id,
      ...shirtPieceDimensions(piece),
      moves: [],
      nativeMarks,
    },
  };
}
it('repairs two source marks by stable identity after reindexing and restores both in history', async () => {
  const { fixture: base, source: input } = await source();
  const plan = (edits) => ({
    base,
    edits,
    candidate: applyShirtPieceEdits(base, edits),
    operate(id, op) {
      const item = reviewMarks(base, edits).find(
        (v) => v.id === id && v.mark.key === op.repair.key && !v.choice,
      );
      if (!item) throw Error('Stale source mark');
      return plan(decide(base, edits, item, op.repair.action, op.repair.at));
    },
  });
  const root = plan({}),
    start = beginDesk(root.candidate, root);
  const target = (state) =>
    repairTarget(
      state,
      inspectPattern(state.plan, new Set(), { unit: 'mm', limit: 3 }).find((r) => r.mark),
    );
  const a = target(start);
  const middle = tryRepair(start, a, {
    kind: 'production',
    repair: { key: a.item.mark.key, action: 'internal' },
  }).next;
  const b = target(middle);
  expect(b.item.mark.index).toBe(1);
  expect(() => placeOnCut(b, b.at, 0.2)).toThrow('Tap');
  const at = { x: b.item.mark.q.x, y: b.item.mark.q.y - 12 };
  const final = tryRepair(middle, b, placeOnCut(b, at, 1)).next;
  expect(reviewContour(base, final.plan.candidate, a.id, new Set()).changedIds.has(a.id)).toBe(
    true,
  );
  expect(target(travelDesk(final, false)).item.mark.key).toBe(b.item.mark.key);
  const raw = JSON.stringify({
    active: a.id,
    version: 'v',
    past: final.past,
    future: [],
    result: draftResult(final.plan),
  });
  const restored = restoreDesk(raw, base, root, 'v').state;
  expect((await checkProduction(restored.plan.candidate, input)).status).toBe('passed');
  expect((await checkProduction(start.plan.candidate, input)).issue.code).toBe('notch');
});

it.each(['r12', 'r2000'])(
  'round trips placement lines and adjacent drills as distinct features in %s',
  async (dialect) => {
    const { fixture, source: input } = await source(false);
    const job = shirtPatternWriteJob(fixture, input);
    const sample = job.pieces[0].sizes[0];
    const base = { origin: 'operator', confidence: 1, ranges: [] };
    const ring = Array.from({ length: 20 }, (_, i) => ({
      x: 72 + 5 * Math.cos((Math.PI * i) / 10),
      y: 95 + 5 * Math.sin((Math.PI * i) / 10),
    }));
    job.dialect = dialect;
    const square = [
      { x: 150, y: 50 },
      { x: 160, y: 50 },
      { x: 160, y: 60 },
      { x: 150, y: 60 },
    ];
    sample.internal = [ring, square].map((pts) => ({
      ...base,
      kind: 'internal',
      closed: true,
      pts,
    }));
    sample.drills = [
      { ...base, kind: 'drill', at: { x: 120, y: 120 } },
      { ...base, kind: 'drill', form: 'circle', sizeMm: 12, at: { x: 220, y: 170 } },
      { ...base, kind: 'drill', form: 'circle', sizeMm: 17, at: { x: 180, y: 140 } },
    ];
    const fileName = 'placement-and-drill.dxf';
    const output = await verifyCardDxf({ job, ranks: fixture.sourceRanks, fileName });
    const loaded = await readShirtPatternSource({ file: new File([output.bytes], fileName) });
    const again = shirtPatternWriteJob(loaded.fixture, loaded.source).pieces[0].sizes[0];
    expect(again.internal).toHaveLength(2);
    expect(again.internal[0].closed).toBe(true);
    expect(again.internal[1].closed).toBe(true);
    const checkDrills = (piece) => {
      expect(piece.internal).toHaveLength(2);
      expect(piece.drills).toHaveLength(3);
      expect(piece.drills.map((d) => Math.round(d.at.x)).sort()).toEqual([120, 180, 220]);
      for (const [x, diameter] of [[220, 12], [180, 17]]) {
        const drill = piece.drills.find((d) => Math.round(d.at.x) === x);
        expect(drill.form).toBe('circle');
        expect(drill.sizeMm).toBeCloseTo(diameter, 1);
      }
    };
    checkDrills(again);
    const second = await verifyCardDxf({
      job: { ...shirtPatternWriteJob(loaded.fixture, loaded.source), dialect },
      ranks: loaded.fixture.sourceRanks,
      fileName,
    });
    const twice = await readShirtPatternSource({ file: new File([second.bytes], fileName) });
    checkDrills(shirtPatternWriteJob(twice.fixture, twice.source).pieces[0].sizes[0]);
  },
);

it('reopens an explicitly empty notch set without borrowing the sample notches', async () => {
  const { fixture, source: input } = await source();
  let edits = {};
  for (const item of reviewMarks(fixture, edits)) edits = decide(fixture, edits, item, 'edge');
  const f = applyShirtPieceEdits(fixture, edits);
  const job = shirtPatternWriteJob(f, input);
  const piece = job.pieces[0],
    sample = piece.sizes[0];
  expect(sample.notches).toHaveLength(2);
  const medium = { token: 'M', name: 'M', sizeId: 1, sourceLabel: 'M', rank: 0 };
  const large = { token: 'L', name: 'L', sizeId: 2, sourceLabel: 'L', rank: 1 };
  const extra = await readShirtPatternSource({
    file: new File(
      [
        nativeSample({ stitch: true, marks: false })
          .replaceAll('\n300\n', '\n330\n')
          .replaceAll('\n290\n', '\n320\n'),
      ],
      'larger.dxf',
    ),
  });
  const empty = {
    ...shirtPatternWriteJob(extra.fixture, extra.source).pieces[0].sizes[0],
    sizeToken: 'L',
    rank: 1,
    sizeId: 2,
    notches: [],
  };
  const fileName = 'independent.dxf';
  const output = await verifyCardDxf({
    job: {
      ...job,
      sizes: [medium, large],
      pieces: [{ ...piece, sizes: [{ ...sample, sizeToken: 'M' }, empty] }],
    },
    ranks: f.sourceRanks,
    fileName,
  });
  const result = async (size) => {
    const loaded = await readShirtPatternSource({ file: new File([output.bytes], fileName) }, size);
    return shirtPatternWriteJob(loaded.fixture, loaded.source).pieces[0].sizes[0].notches;
  };
  expect(await result('L')).toHaveLength(0);
  expect(await result('M')).toHaveLength(2);
});

async function replay(fixture, source, edits, rul) {
  const { blob } = await makeShirtProjectDownload(fixture, source, {
    gradingRules: rul,
    editable: { edits, seams: [], geometry: { pieces: [], removed: [] } },
    placements: fixture.pieces.map(({ pieceId }) => ({
      pieceId,
      sourceOriginM: [0, 0, 0],
      translationM: [0, 0, 0],
      rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    })),
  });
  const archive = await readShirtProjectArchive(new File([blob], 'review.zip'));
  const loaded = await readShirtPatternSource(archive.document, fixture.projection.sizeToken);
  const restored = applyShirtPieceEdits(loaded.fixture, archive.editable.edits);
  const sizes = (f, s) =>
    shirtPatternWriteJob(f, s).pieces.map((p) => [
      p.identity,
      p.sizes[0].cut,
      p.sizes[0].seam,
      p.sizes[0].notches,
      p.sizes[0].internal,
    ]);
  expect(sizes(restored, loaded.source)).toEqual(sizes(fixture, source));
  return restored;
}

it('retains the original address after an internal conversion and a manual slide, through ZIP and DXF', async () => {
  const { fixture: f, source: s } = await source();
  const [first, second] = reviewMarks(f, {});
  const before = await checkProduction(f, s);
  expect(before.issue).toMatchObject({
    code: 'notch',
    pieceId: first.id,
    mark: first.mark.key,
    index: 0,
  });
  const edits = decide(f, {}, first, 'internal');
  const changed = applyShirtPieceEdits(f, edits);
  const middle = await checkProduction(changed, s);
  const rows = reviewMarks(f, edits);
  expect(middle.issue).toMatchObject({ code: 'notch', index: placedMarkIndex(rows, second) });
  expect(middle.issue.mark).not.toBe(second.mark.key);
  const at = { x: second.mark.q.x, y: second.mark.q.y - 12 };
  const final = decide(f, edits, second, 'edge', at);
  const fixed = applyShirtPieceEdits(f, final);
  const n = checkPlacedMark(fixed, rows, second);
  expect(n.at).toEqual(at);
  const restored = await replay(fixed, s, final);
  const checked = await checkProduction(restored, s);
  expect(checked.status).toBe('passed');
  const reopened = await readShirtPatternSource({
    file: new File([checked.output.blob], 'again.dxf'),
  });
  const size = shirtPatternWriteJob(reopened.fixture, reopened.source).pieces[0].sizes[0];
  expect(size.internal).toHaveLength(1);
  expect(size.notches).toHaveLength(1);
  expect(size.notches[0].at.y - Math.min(...size.cut.map((p) => p.y))).toBeCloseTo(
    at.y - Math.min(...second.cut.map((p) => p.y)),
    2,
  );
  expect((await checkProduction(f, s)).issue).toEqual(before.issue);
});
it('checks native pieces against the drawing and keeps imported sizes and materials strict', async () => {
  const panel = await source(false);
  const piece = shirtPatternWriteJob(panel.fixture, panel.source).pieces[0].sizes[0];
  const draft = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000001',
    name: 'Test',
    size: 'M',
  });
  const f = applyWorkspacePattern(draft.fixture, {
    removed: [],
    pieces: [
      {
        id: 'Front',
        name: 'Front',
        outline: piece.cut,
        sewing: piece.seam,
        features: [...panel.fixture.pieceFeatures.values()][0],
      },
    ],
  });
  const output = await checkProduction(f, draft.source);
  expect(output.status, JSON.stringify(output.issue)).toBe('passed');
  expect(output.sizes).toEqual(['M']);
  const mixed = { ...f, patternSlots: new Map([['Front', 'TECH_CARD_BOM_PURPOSE_POCKETING']]) };
  expect((await checkProduction(mixed, draft.source)).issue).toMatchObject({
    code: 'fabric',
    pieceId: 'Front',
    size: 'M',
  });
  for (const [fixture, input] of [
    [f, panel.source],
    [{ ...f, sourceSizeTokens: ['M', 'L'] }, draft.source],
    [{ ...f, pieces: [] }, draft.source],
  ]) {
    expect((await checkProduction(fixture, input)).issue?.code).toBe('size');
  }
});
it('blocks collisions in both orders, stale targets and corrupt requests', async () => {
  const { fixture: f } = await source();
  const [a, b] = reviewMarks(f, {});
  for (const [first, second] of [
    [a, b],
    [b, a],
  ]) {
    const edits = decide(f, decide(f, {}, first, 'edge'), second, 'edge', first.mark.q);
    expect(() => applyShirtPieceEdits(f, edits)).toThrow(/overlap/);
  }
  expect(() => applyShirtPieceEdits(f, decide(f, {}, a, 'edge', a.mark.n.at))).toThrow(
    /cut changed/,
  );
  expect(isShirtPieceEdit(decide(f, {}, a, 'internal', a.mark.n.at)[a.id])).toBe(false);
  expect(isShirtPieceEdit(decide(f, {}, a, 'edge', { x: NaN, y: 0 })[a.id])).toBe(false);
});
it('does not count a mark already converted into a line as an occupied notch', async () => {
  const { fixture } = await source();
  const [a, b] = reviewMarks(fixture, {});
  const { x, y } = a.mark.q;
  const n = {
    ...b.mark.n,
    at: { x: x + 0.8, y },
    seg: [
      { x: x + 0.8, y },
      { x: x + 4.8, y },
    ],
  };
  const features = { internal: [], notches: [a.mark.n, n] };
  const rows = misplacedMarks({ cut: a.cut, seam: a.seam, ...features });
  expect(rows).toHaveLength(2);
  const move = { action: 'edge', key: rows[0].key };
  const convert = { action: 'internal', key: rows[1].key };
  expect(() => classifyMarks(features, [move], a.cut, a.seam)).toThrow(/overlap/);
  const result = classifyMarks(features, [convert, move], a.cut, a.seam);
  expect(result.notches).toHaveLength(1);
  expect(result.internal).toHaveLength(1);
});
it('discards a late file, protects the download and never replays a pending write in a background check', async () => {
  const { fixture: f, source: s } = await source(false);
  const storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (k) => storage.get(k) ?? null,
    setItem: vi.fn(),
    removeItem: vi.fn(),
  });
  try {
    const k = shirtPieceStorageKey(f);
    const passed = await checkProduction(f, s);
    expect(passed.status).toBe('passed');
    storage.set(k, 'changed');
    expect(passed.assertCurrent).toThrow(/changed/);
    const late = await checkProduction(f, s, undefined, async (input) => {
      const output = await verifyCardDxf(input);
      storage.set(k, 'changed again');
      return output;
    });
    expect(late.status).toBe('blocked');
    expect(late.output).toBeUndefined();
    storage.set('lekalo:contour-pending:1:' + shirtWorkspaceIdentity(f), '{}');
    expect((await checkProduction(f, s)).issue.detail).toMatch(/interrupted/);
    expect(localStorage.setItem).not.toHaveBeenCalled();
    expect(localStorage.removeItem).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

// Private data stays in the ignored report folder. Exercise the exact affected
// size instead of assuming the first size opened by the operator was affected.
it.runIf(!!process.env.LEKALO_MARK_REPORT)(
  'repairs and replays the reported native marks across the collection',
  async () => {
    const folder = process.env.LEKALO_MARK_REPORT;
    const manifest = JSON.parse(read(process.env.LEKALO_MANIFEST || 'test-results/20d/in.json'));
    const cases = read(folder + '/results.jsonl', 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l))
      .filter((r) => r.issue?.code === 'notch');
    expect(cases.length).toBeGreaterThan(0);
    const results = [];
    for (const { id, issue } of cases) {
      const m = manifest.find((c) => c.id === id);
      const file = new File([read(m.path)], m.name);
      const rul = m.rul ? new File([read(m.rul)], basename(m.rul)) : undefined;
      const { fixture: f, source: s } = await readShirtPatternSource({ file, rul }, issue.size);
      const items = reviewMarks(f, {});
      const first = items.find((r) => r.id === issue.pieceId && r.mark.key === issue.mark);
      expect(first, id).toBeDefined();
      function simulate(f) {
        const items = reviewMarks(f, {});
        let edits = {};
        let converted = 0,
          moved = 0,
          held = 0;
        for (const item of items) {
          if (item.mark.inside) {
            edits = decide(f, edits, item, 'internal');
            converted++;
          } else if (!item.mark.collision) {
            const next = decide(f, edits, item, 'edge');
            try {
              const after = applyShirtPieceEdits(f, next);
              checkPlacedMark(after, reviewMarks(f, edits), item);
              edits = next;
              moved++;
            } catch (e) {
              if (!/overlap/.test(e.message)) throw e;
              held++;
            }
          } else held++;
        }
        const fixed = applyShirtPieceEdits(f, edits);
        expect(reviewMarks(f, edits).filter((r) => !!r.choice)).toHaveLength(converted + moved);
        expect(reviewMarks(f, {})).toEqual(items);
        return { fixed, edits, converted, moved, held };
      }
      const { fixed, edits, converted, moved, held } = simulate(f);
      await replay(fixed, s, edits, rul);
      const next = await checkProduction(fixed, s);
      const trials = [{ size: issue.size, converted, moved, held }];
      // Every size is loaded and classified in its own coordinate system. Never
      // reuse an index or a position from a neighbouring size as a decision.
      const storage = new Map();
      vi.stubGlobal('localStorage', {
        getItem: (k) => storage.get(k) ?? null,
        setItem: vi.fn(),
        removeItem: vi.fn(),
      });
      try {
        for (const size of f.sizeOptions) {
          if (size === issue.size) continue;
          const { fixture: other } = await readShirtPatternSource({ file, rul }, size);
          const trial = simulate(other);
          trials.push({ size, converted: trial.converted, moved: trial.moved, held: trial.held });
          if (Object.keys(trial.edits).length)
            storage.set(shirtPieceStorageKey(other), JSON.stringify(trial.edits));
        }
        const all = await checkProduction(fixed, s);
        if (all.issue?.code === 'G8-monotone') {
          const pairs = all.issue.gradePairs;
          expect(pairs?.[0]?.size, id).toBe(all.issue.size);
          for (const pair of pairs) {
            const rings = fixed.gradeContours.get(all.issue.pieceId);
            expect(rings?.has(pair.size), id).toBe(true);
            expect(rings?.has(pair.peer), id).toBe(true);
            expect(pair.size, id).not.toBe(pair.peer);
          }
        }
        expect(localStorage.setItem).not.toHaveBeenCalled();
        expect(localStorage.removeItem).not.toHaveBeenCalled();
        if (all.status === 'passed') {
          const dxf = new File([all.output.blob], 'again.dxf');
          for (const size of all.sizes) {
            const { fixture: copy } = await readShirtPatternSource({ file: dxf }, size);
            expect(copy.projection.sizeToken).toBe(size);
            expect(reviewMarks(copy, {})).toHaveLength(0);
          }
        }
        results.push({
          id,
          size: issue.size,
          converted,
          moved,
          held,
          after: next.issue?.code ?? next.status,
          otherSize: next.issue?.size,
          trials,
          range: all.issue?.code ?? all.status,
          comparison: all.issue?.gradePairs,
          remaining: all.issue?.detail?.slice(0, 200),
        });
      } finally {
        vi.unstubAllGlobals();
      }
      writeFileSync(folder + '/marks.json', JSON.stringify(results, null, 2));
    }
  },
  900000,
);
const oneOutline = async (layer = 1, marks = false) => {
  const panel = await readShirtPatternSource({
    file: new File([nativeSample({ layer, marks })], 'pair.dxf'),
  });
  const f = panel.fixture;
  const piece = f.pieces[0],
    id = piece.pieceId;
  const previous = { name: 'Panel', ...shirtPieceDimensions(piece), moves: [] };
  return {
    ...panel,
    id,
    piece,
    previous,
    layers: (f) => productionLayers(f, f.tableProjection.pieces[0]),
  };
};
it.each([
  [1, 'inside', 10],
  [1, 'outside', 7],
  [1, 'zero', 0],
  [14, 'outside', 10],
  [14, 'zero', 0],
])(
  'pairs layer %i using %s at %i mm, then restores ZIP and verifies DXF',
  async (layer, mode, mm) => {
    const { fixture: f, source, id, previous, layers } = await oneOutline(layer);
    const choice = { mode, mm };
    const original = layers(f).cut;
    expect(pairOptions(f, f, id).modes).toContain(mode);
    const edit = pairEdit(f, f, id, previous, choice);
    expect(isShirtPieceEdit(edit)).toBe(true);
    const edits = { [id]: edit };
    const fixed = applyShirtPieceEdits(f, edits);
    checkPairChange(f, fixed, id, choice);
    const after = layers(fixed);
    expect(after[mode === 'outside' ? 'seam' : 'cut']).toEqual(original);
    expect(pairGauge(after)?.label).toBe(mm + ' mm');
    expect(layers(f).cut).toEqual(original);
    const restored = await replay(fixed, source, edits);
    const checked = await checkProduction(restored, source);
    expect(checked.issue).toBeUndefined();
    expect(checked.status).toBe('passed');
  },
);
it('retains the exact dual-contour gesture on generated sewing after a ZIP round trip', async () => {
  const { fixture: f, source, id, previous, layers } = await oneOutline();
  const edit = pairEdit(f, f, id, previous, { mode: 'inside', mm: 10 });
  const fixed = applyShirtPieceEdits(f, { [id]: edit });
  const [v] = stitchStations(fixed, fixed.pieces[0]);
  const move = materialMotion(fixed, id, {
    vertexId: v.vertexId,
    offsets: [{ vertexId: v.vertexId, dx: 1, dy: 1 }],
  });
  const edits = { [id]: { ...edit, moves: [move] } };
  const shifted = applyShirtPieceEdits(f, edits);
  expect(layers(shifted).seam[0]).toEqual({ x: v.pointMm.x + 1, y: v.pointMm.y + 1 });
  expect(pairOptions(f, shifted, id, edits[id]).modes).toEqual([]);
  const restored = await replay(shifted, source, edits);
  expect((await checkProduction(restored, source)).status).toBe('passed');
});
it('does not reinterpret a known sewing layer, alter native pairs or infer zero from an empty width', async () => {
  const { fixture: f, id, previous } = await oneOutline(14);
  expect(() => pairEdit(f, f, id, previous, { mode: 'inside', mm: 10 })).toThrow();
  for (const mm of [NaN, 0, -1, 0.01, 100.1, Infinity]) {
    expect(() => pairEdit(f, f, id, previous, { mode: 'outside', mm })).toThrow();
    expect(isShirtPieceEdit({ ...previous, stitchInsetMm: mm })).toBe(false);
  }
  expect(isShirtPieceEdit({ ...previous, stitchInsetMm: 10, zeroAllowance: true })).toBe(false);
  const { fixture: known } = await source(false);
  expect(pairOptions(known, known, known.pieces[0].pieceId).modes).toEqual([]);
  const { fixture: raw, id: key, previous: state } = await oneOutline(1, true);
  const choice = { mode: 'inside', mm: 10 };
  const proposed = applyShirtPieceEdits(raw, { [key]: pairEdit(raw, raw, key, state, choice) });
  expect(() => checkPairChange(raw, proposed, key, choice)).toThrow(/Notch/);
});
it('protects the drawn fold, moves a fractional notch by the width and preserves its sewing station', async () => {
  const { fixture: f, id, previous, piece, layers } = await oneOutline();
  const v = piece.contours[0].vertices;
  const edge = (i) => [v[i].vertexId, v[i + 1].vertexId];
  const marks = [
    { pieceId: id, id: 'axis', mode: 'cut-fold', points: [], edges: edge(0) },
    { pieceId: id, id: 'match', mode: 'notch', points: [], edges: edge(1), edgeFraction: 0.4 },
  ];
  const before = applyShirtDrawnMarks(f, marks);
  expect(pairOptions(f, before, id).modes).toEqual(['outside', 'zero']);
  const choice = { mode: 'outside', mm: 10 };
  const edit = pairEdit(f, before, id, previous, choice);
  const after = applyShirtDrawnMarks(applyShirtPieceEdits(f, { [id]: edit }), marks);
  checkPairChange(before, after, id, choice);
  const { cut, seam, features } = layers(after);
  expect(closestOnPolyline(v[0].pointMm, cut, true).d).toBeLessThan(0.02);
  expect(closestOnPolyline(v[1].pointMm, cut, true).d).toBeLessThan(0.02);
  const [n] = features.notches;
  expect(n.seamSourceAt).toEqual(layers(before).features.notches[0].at);
  expect(n.markId).toBe('match');
  expect(closestOnPolyline(n.at, seam, true).d).toBeCloseTo(10, 2);
  expect(closestOnPolyline(n.at, cut, true).d).toBeLessThan(0.001);
  expect(pairGauge(layers(after), undefined, n.at).label).toBe('10 mm');
  expect(pairGauge(layers(after), undefined, v[0].pointMm).label).toBe('0 mm');
});
it('does not rebind detected, grouped or detached operator marks on a generated cut', async () => {
  const { fixture: f, id, previous, layers } = await oneOutline();
  const { cut, seam } = layers(applyShirtPieceEdits(f, { [id]: { ...previous, allowanceMm: 10 } }));
  const at = { x: (seam[0].x + seam[1].x) / 2, y: (seam[0].y + seam[1].y) / 2 };
  const raw = {
    at,
    seg: [at, { x: at.x + 1, y: at.y + 4 }],
    depthMm: Math.hypot(1, 4),
    origin: 'operator',
  };
  for (const n of [
    { ...raw, origin: 'detected' },
    { ...raw, authoredGroup: { groupId: 'g' } },
    { ...raw, at: { x: at.x + 1, y: at.y + 1 } },
  ])
    expect(bindStitchNotch(n, seam, cut)).toBe(n);
  const moved = bindStitchNotch(raw, seam, cut);
  expect(moved.seamSourceAt).toEqual(at);
  expect(moved.depthMm).toBe(raw.depthMm);
  expect(moved.seg[1]).toEqual({ x: moved.at.x + 1, y: moved.at.y + 4 });
  expect(bindStitchNotch(moved, seam, cut)).toBe(moved);
});
it('preserves the position along a split seam when an allowance extends both ends of a waistband', async () => {
  const { fixture: empty } = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000075',
    name: 'Waistband',
    size: 'M',
  });
  const outline = [
    [0, 0],
    [180, 0],
    [770, 0],
    [990, 0],
    [990, 80],
    [0, 80],
  ].map(([x, y]) => ({ x, y }));
  const base = applyWorkspacePattern(empty, {
    removed: [],
    pieces: [{ id: 'waist', name: 'Waistband', outline }],
  });
  const piece = base.pieces[0],
    vertices = piece.contours[0].vertices;
  const marks = [
    {
      pieceId: 'waist',
      id: 'join',
      mode: 'notch',
      edges: [vertices[0].vertexId, vertices[3].vertexId],
      edgeFraction: 280 / 990,
      points: [],
    },
  ];
  const edit = { name: 'Waistband', ...shirtPieceDimensions(piece), moves: [] };
  const get = (f) =>
    productionLayers(applyShirtDrawnMarks(f, marks), f.tableProjection.pieces[0]).features
      .notches[0];
  const n = get(base);
  for (const mm of [7.5, 10, 15]) {
    const f = applyShirtPieceEdits(base, { waist: { ...edit, allowanceMm: mm } });
    const updated = get(f);
    expect(updated.seamSourceAt).toEqual(n.at);
    expect(updated.at.x).toBeCloseTo(n.at.x, 5);
    expect(updated.at.y).toBeCloseTo(n.at.y - mm, 5);
    expect(updated.depthMm).toBeCloseTo(n.depthMm, 5);
  }
});
