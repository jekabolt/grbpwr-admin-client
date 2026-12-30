import { changedArtwork, type MarkDifference } from './exchange-check';
import { expect, it } from 'vitest';
import { unzipSync } from 'fflate';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';
import {
  twoPieceDxf,
  baseDxf,
  SPEC_RUL,
  V,
  T,
  P,
} from '../../../../../scripts/pattern-import/rul-fixture';
import { reviewContourSet } from './contour-review';
import { readCutSources, assignContourSources } from './contour-files';
import { fitRevision } from './revision-fit';
import { readShirtPatternSource } from '../pattern-source';
import {
  applyWorkspacePattern,
  workspacePatternSchema,
  type WorkspacePatternGeometry,
} from '../workspace-pieces';
import { saveGradeSheet } from './document';
import { commitGradeEdit, pointValues, previewGradeEdit, readPieceGrading } from './operations';
import {
  applyRevision,
  planRevisions,
  readRuleSource,
  compareRuleSource,
  compareRevision,
  revisionMovement,
  reviewRuleRevision,
  previewRevision,
  pendingAssignments,
  toggleAssignment,
  ruleTraversal,
  type RevisionChoices,
} from './revision';

it('measures movement from the local cut in pattern space and keeps diagonals unsigned', () => {
  const p = { x: 8, y: -7 };
  expect(revisionMovement(p, p)).toBeUndefined();
  expect(revisionMovement(p, { x: 8.25, y: -7 })).toEqual({ mm: 0.25, direction: 'right' });
  expect(revisionMovement(p, { x: 8, y: -9 })).toEqual({ mm: 2, direction: 'down' });
  expect(revisionMovement(p, { x: 5, y: -3 })).toEqual({ mm: 5, direction: undefined });
});

it('reports a moved supplier notch without offering any cut edits', async () => {
  const { model, file, rul } = await setup();
  const original = await reviewRuleRevision(model, file, rul);
  expect(original.fileMarks).toEqual([]);
  const changed = new File([baseDxf().replace(P('4', 100, 0), P('4', 120, 0))], file.name);
  const review = await reviewRuleRevision(model, changed, rul);
  expect(review.rows).toEqual([]);
  expect(review.fileMarks).toContainEqual({ size: '36', details: ['notches'] });
  const sheet = review.markDrawings!.find((d) => d.size === '36')!;
  const [change] = sheet.differences;
  expect(change.kind).toBe('notches');
  expect(Math.abs(change.incoming!.path[0].x + sheet.dx - change.original!.path[0].x)).toBeCloseTo(
    20,
  );
  const art = sheet.original.art!,
    features = art.features!;
  const differences: MarkDifference[] = [];
  const withDrills = (xs: number[]) => ({
    ...art,
    features: {
      ...features,
      drills: xs.map((x) => ({
        at: { x, y: 0 },
        kind: 'drill' as const,
        origin: 'derived' as const,
        ranges: [],
        confidence: 1,
      })),
    },
  });
  expect(
    changedArtwork(withDrills([2, 4, 6]), withDrills([6, 4, 2]), { dx: 0, dy: 0 }, differences),
  ).toEqual([]);
  expect(
    changedArtwork(withDrills([2, 4, 6]), withDrills([3, 5, 6]), { dx: 0, dy: 0 }, differences),
  ).toEqual(['drills']);
  expect(differences).toHaveLength(4);
  expect(differences.every((d) => !d.original || !d.incoming)).toBe(true);
  expect(() =>
    planRevisions(model.workspace, model.fixture, [{ review, choices: new Map() }]),
  ).toThrow(/No matching changes/);
});

it('detects a changed table name and breaks without a new contour or a workspace transaction', async () => {
  const { model, file, rul } = await setup();
  const next = new File(
    [SPEC_RUL.replace('B9000', 'B9001').replace('RULE: DELTA 1', 'BREAK: 40\r\nRULE: DELTA 1')],
    rul.name,
  );
  await expect(reviewRuleRevision(model, file, next)).rejects.toThrow(/not one export/);
  const renamed = new File([baseDxf().replace('B9000', 'B9001')], file.name);
  const review = await reviewRuleRevision(model, renamed, next);
  expect(review.rows).toHaveLength(0);
  expect(review.fileMarks).toHaveLength(0);
  expect(review.ruleChanges).toEqual([
    { label: 'Table name', before: 'B9000', after: 'B9001' },
    { label: 'Break sizes', before: 'None', after: '40' },
  ]);
  expect((await reviewRuleRevision(model, file, rul)).ruleChanges).toEqual([]);
});

it('names the reassigned point when a different rule produces exactly the same shape', async () => {
  const { model, file, rul } = await setup();
  const rule = SPEC_RUL.slice(
    SPEC_RUL.indexOf('RULE: DELTA 1'),
    SPEC_RUL.indexOf('RULE: DELTA 2'),
  ).replace('DELTA 1', 'DELTA 7');
  const next = new File([SPEC_RUL.replace('RULE: DELTA 1', rule + 'RULE: DELTA 1')], rul.name);
  const remapped = new File(
    [baseDxf().replace(T('1', 0, 0, '# 1'), T('1', 0, 0, '# 7'))],
    file.name,
  );
  const review = await reviewRuleRevision(model, remapped, next);
  expect(review.assignments).toMatchObject([
    { point: 'P1', original: '1', incoming: '7', movements: [] },
  ]);
  expect(review.rows).toHaveLength(0);
  expect(pendingAssignments(review)).toHaveLength(0);
  expect(() => applyRevision(model.workspace, review, new Map())).toThrow(/No matching changes/);
});

it('requires a separate decision for each base point before resolving local edits, even if they share a rule', async () => {
  const { file, rul, model, open, change } = await setup();
  const incoming = new File(
    [baseDxf().replaceAll('# 2', '# 8').replaceAll('# 3', '# 9')],
    file.name,
  );
  const updated = new File(
    [
      SPEC_RUL.replace('DELTA 2', 'DELTA 8')
        .replace('DELTA 3', 'DELTA 9')
        .replace(' 3.00, 0.00 6.00', ' 4.50, 0.00 6.00') + '\r\n',
    ],
    rul.name,
  );
  const local = change('38', 8);
  let review = await reviewRuleRevision(open(local), incoming, updated);
  const changes = pendingAssignments(review);
  expect(changes.map((a) => a.incoming)).toEqual(['8', '9', '8']);
  expect(changes[1].movements).toEqual([{ size: '38', mm: 1.5, direction: 'right' }]);
  expect(() => previewRevision(review, new Map())).toThrow(/Confirm rule change/);
  const other = await reviewRuleRevision(model, incoming, updated);
  expect(() => toggleAssignment(other, changes[0])).toThrow(/new file/);
  review = toggleAssignment(toggleAssignment(review, changes[0]), changes[1]);
  expect(() => applyRevision(local, review, new Map())).toThrow(/Confirm rule change/);
  review = toggleAssignment(review, changes[2]);
  expect(() => previewRevision(review, new Map())).toThrow(/Resolve conflicts/);
  const choices: RevisionChoices = new Map([
    ['38', new Map(review.rows[0].conflicts.map((c) => [c.index, 'local' as const]))],
  ]);
  const accepted = workspacePatternSchema.parse(applyRevision(local, review, choices));
  const restored = open(accepted);
  expect(restored.sheet.rows.find((r) => r.size === '38')?.revision?.reassignments).toEqual(
    changes.map(({ point, original, incoming }) => ({ point, original, incoming })),
  );
  expect(pointValues(restored, changes[1].point).get('38')?.x).toBeCloseTo(8);
  expect(
    restored.sheet.anchors
      .find((a) => a.id === changes[1].point)
      ?.links.find((l) => l.size === '38')?.ruleId,
  ).toBe('3');
  expect((await reviewRuleRevision(restored, incoming, updated)).rows).toHaveLength(0);
  const reverted = await reviewRuleRevision(restored, file, rul);
  expect(pendingAssignments(reverted)[1]).toMatchObject({
    original: '3',
    incoming: '3',
    previous: [{ size: '38', rule: '9' }],
  });
  expect(() => applyRevision(accepted, reverted, choices)).toThrow(/Confirm rule change/);
  expect(() => applyRevision(local, toggleAssignment(review, changes[0]), choices)).toThrow(
    /Confirm rule change/,
  );
});

it('refuses ambiguous base positions and unverified assignments within a size', async () => {
  const { file, incoming, model } = await setup();
  const source = await readRuleSource(file, incoming, '36');
  const sheet = source.incoming.importedGrading!.get(model.sheet.pieceId)!;
  const point = sheet.anchors[0];
  sheet.anchors.push({ ...point, id: 'extra' });
  expect(() => compareRuleSource(model, source)).toThrow(/Review the grade point bindings/);
  sheet.anchors.pop();
  point.links.find((l) => l.size === '38')!.ruleId = '8';
  const review = compareRuleSource(model, source);
  expect(review.rows).toHaveLength(0);
  expect(review.issues).toContainEqual({
    size: '38',
    reason: 'Confirm the order of the rule points',
  });
});

async function setup() {
  const file = new File([baseDxf()], 'front.dxf');
  const rul = new File([SPEC_RUL], 'front.rul');
  const { fixture, source } = await readShirtPatternSource({ file, rul }, '36');
  const id = fixture.pieces[0].pieceId;
  const open = (s: WorkspacePatternGeometry) =>
    readPieceGrading(applyWorkspacePattern(fixture, s), s, id);
  const model = open({ pieces: [], removed: [] });
  const point = model.sheet.anchors.find((a) => a.links[0].ruleId === '3')!.id;
  const change = (size: string, x: number) =>
    commitGradeEdit(
      model.workspace,
      previewGradeEdit(model, point, { mode: 'base', scope: 'only', size, value: { x } }),
    );
  const incoming = new File([SPEC_RUL.replace(' 3.00, 0.00 6.00', ' 4.50, 0.00 6.00')], 'new.rul');
  return { file, incoming, point, open, model, change, source, rul };
}

it.each([false, true])(
  're-opens the project archive with the original DXF, original rules and latest accepted coordinates (renumbered %s)',
  async (renumbered) => {
    const { model, point, open, file, rul, source, incoming } = await setup();
    const supplierDxf = renumbered
      ? new File([baseDxf().replaceAll('# 3', '# 9')], file.name)
      : file;
    const supplierRul = renumbered
      ? new File([(await incoming.text()).replace('DELTA 3', 'DELTA 9')], incoming.name)
      : incoming;
    let revision = await reviewRuleRevision(model, supplierDxf, supplierRul);
    if (renumbered) revision = toggleAssignment(revision, pendingAssignments(revision)[0]);
    const geometry = applyRevision(model.workspace, revision, new Map());
    const updated = open(geometry).fixture;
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
    const archive = await readShirtProjectArchive(new File([blob], 'revised.zip'));
    const zip = unzipSync(new Uint8Array(await blob.arrayBuffer()));
    const original = new File([Uint8Array.from(zip['source/original.dxf'])], file.name);
    const rules = new File([Uint8Array.from(zip['source/grade.rul'])], rul.name);
    expect(await original.text()).toBe(baseDxf());
    expect(await rules.text()).toBe(SPEC_RUL);
    const { fixture } = await readShirtPatternSource({ file: original, rul: rules }, '36');
    const state = archive.editable.geometry;
    const restored = readPieceGrading(
      applyWorkspacePattern(fixture, state),
      state,
      model.sheet.pieceId,
    );
    expect(pointValues(restored, point).get('38')?.x).toBeCloseTo(4.5);
    expect((await reviewRuleRevision(restored, supplierDxf, supplierRul)).rows).toEqual([]);
    for (const [size, ring] of model.rings)
      expect(restored.rings.get(size)?.outline).toEqual(
        size === '38' ? revision.rows[0].revision.outline : ring.outline,
      );
    if (renumbered)
      expect(restored.sheet.rows.find((r) => r.size === '38')!.revision!.reassignments).toEqual([
        { point, original: '3', incoming: '9' },
      ]);
    const later = new File([SPEC_RUL.replace(' 3.00, 0.00 6.00', ' 6.25, 0.00 6.00')], 'next.rul');
    let next = await reviewRuleRevision(restored, file, later);
    if (renumbered) next = toggleAssignment(next, pendingAssignments(next)[0]);
    expect(next.rows[0].conflicts).toEqual([]);
    expect(
      pointValues(open(applyRevision(state, next, new Map())), point).get('38')?.x,
    ).toBeCloseTo(6.25);
  },
);

it('retains the old stations on reversed, differently sampled input and locates a lost corner', () => {
  const a = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 80 },
    { x: 0, y: 80 },
  ];
  const b = [a[2], a[1], { x: 25, y: 0 }, a[0], a[3]];
  const pairs: [number, number][] = [
    [0, 3],
    [1, 1],
    [2, 0],
    [3, 4],
  ];
  const fit = fitRevision(a, b, pairs)!;
  expect(fit.mm).toBeLessThan(1e-6);
  expect(fit.outline).toEqual(a);
  expect(
    fitRevision(
      b,
      a,
      pairs.map(([i, j]) => [j, i]),
    )?.outline,
  ).toEqual(b);
  b[2] = { x: 60, y: -3 };
  expect(fitRevision(a, b, pairs)).toMatchObject({ mm: 3, peak: 2 });
  expect(
    fitRevision(a, b, [
      [0, 3],
      [1, 0],
      [2, 1],
      [3, 4],
    ]),
  ).toBeUndefined();
  expect(
    fitRevision(a, b, [
      [0, 3],
      [1, 1],
      [2, 1],
      [3, 4],
    ]),
  ).toBeUndefined();
});

it('accepts a resampled source DXF with the same base and preserves all exact assignments', async () => {
  const { model, incoming, point, open } = await setup();
  const dxf = baseDxf()
    .replace(V(200, 150), V(200, 75) + V(200, 150))
    .replace(P('3', 200, 150), P('3', 200, 75) + P('3', 200, 150))
    .replace(T('1', 200, 150, '# -1'), T('1', 200, 75, '# -1') + T('1', 200, 150, '# -1'));
  const file = new File([dxf], 'resampled.dxf');
  const review = await reviewRuleRevision(model, file, incoming);
  expect(review.issues).toEqual([]);
  expect(review.rows.map((r) => r.size)).toEqual(['38']);
  expect(review.rows[0].revision.fit?.vertices).toBe(6);
  expect(review.rows[0].revision.fit?.mm).toBeLessThan(1e-5);
  const result = open(applyRevision(model.workspace, review, new Map()));
  expect(result.stale.size).toBe(0);
  expect(result.rings.get('38')?.outline).toHaveLength(5);
  expect(pointValues(result, point).get('38')?.x).toBeCloseTo(4.5);
  expect((await reviewRuleRevision(result, file, incoming)).rows).toEqual([]);
});

it('recovers one traversal from tagged stations or asks for correspondence', () => {
  expect(
    ruleTraversal(5, [
      [0, 3],
      [2, 1],
      [4, 4],
    ]),
  ).toEqual([3, 2, 1, 0, 4]);
  expect(
    ruleTraversal(5, [
      [0, 3],
      [2, 1],
    ]),
  ).toBeUndefined();
  expect(
    ruleTraversal(5, [
      [0, 3],
      [2, 1],
      [4, 2],
    ]),
  ).toBeUndefined();
  const a = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ];
  const b = [a[0], { x: 1, y: 4 }, a[2]];
  const c = [{ x: 0, y: 1 }, { x: 1, y: 6 }, a[2]];
  expect(compareRevision(a, b, c)).toMatchObject({ peak: 1, max: 2, conflicts: [{ index: 1 }] });
  expect(() => compareRevision(a, b, c.slice(1))).toThrow(/removed/);
});

it('preserves local-only rows and review state, and re-reading the same revision is a no-op', async () => {
  const { file, incoming, point, open, change } = await setup();
  const local = change('40', 8);
  const review = await reviewRuleRevision(open(local), file, incoming);
  expect(review.issues).toEqual([]);
  expect(review.rows.map((r) => r.size)).toEqual(['38']);
  const merged = applyRevision(local, review, new Map());
  const restored = open(workspacePatternSchema.parse(JSON.parse(JSON.stringify(merged))));
  expect(pointValues(restored, point).get('38')?.x).toBeCloseTo(4.5);
  expect(pointValues(restored, point).get('40')?.x).toBeCloseTo(8);
  expect(pointValues(open(local), point).get('38')?.x).toBeCloseTo(3);
  expect(restored.sheet.rows.find((r) => r.size === '38')?.revision?.digest).toHaveLength(64);
  expect((await reviewRuleRevision(restored, file, incoming)).rows).toEqual([]);
  expect(() => applyRevision(merged, review, new Map())).toThrow(/changed/);
});

it('resolves a two-sided revision explicitly, keeps the original witness, and skips protected sizes', async () => {
  const { file, incoming, point, open, change } = await setup();
  const local = change('38', 5);
  const model = open(local);
  const locked = saveGradeSheet(local, { ...model.sheet, locked: ['38'] });
  expect((await reviewRuleRevision(open(locked), file, incoming)).issues).toEqual([
    { size: '38', reason: 'Protected size' },
  ]);
  const review = await reviewRuleRevision(model, file, incoming);
  expect(review.rows[0].conflicts.length).toBeGreaterThan(0);
  expect(() => applyRevision(local, review, new Map())).toThrow(/Resolve/);
  for (const [choice, x] of [
    ['previous', 3],
    ['local', 5],
    ['incoming', 4.5],
  ] as const) {
    const choices: RevisionChoices = new Map([
      ['38', new Map(review.rows[0].changes.map((c) => [c.index, choice]))],
    ]);
    const merged = open(applyRevision(local, review, choices));
    expect(merged.stale.size).toBe(0);
    expect(pointValues(merged, point).get('38')?.x).toBeCloseTo(x);
    expect(merged.sheet.rows.find((r) => r.size === '38')!.original).toEqual(
      model.sheet.rows.find((r) => r.size === '38')!.original,
    );
    expect((await reviewRuleRevision(merged, file, incoming)).rows).toEqual([]);
  }
});

async function pairSetup() {
  const file = new File([twoPieceDxf()], 'both.dxf');
  const { rul, incoming } = await setup();
  const { fixture } = await readShirtPatternSource({ file, rul }, '36');
  const state = { pieces: [], removed: [] };
  const source = await readRuleSource(file, incoming, '36');
  const select = (f: typeof fixture, s: WorkspacePatternGeometry) =>
    f.pieces.map(({ pieceId }) => ({
      review: compareRuleSource(readPieceGrading(f, s, pieceId), source),
      choices: new Map() as RevisionChoices,
    }));
  return { state, fixture, select };
}
it('stages two supplier changes atomically and refuses stale or unresolved selections', async () => {
  const { state, fixture, select } = await pairSetup();
  const items = select(fixture, state);
  expect(items).toHaveLength(2);
  expect(() => planRevisions({ ...state }, fixture, items)).toThrow(/changed/);
  expect(() => planRevisions(state, fixture, [items[0], items[0]])).toThrow(/Duplicate/);
  const { next } = planRevisions(state, fixture, items);
  expect(next.grading?.sheets).toHaveLength(2);
  expect(
    select(applyWorkspacePattern(fixture, next), next).map((i) => i.review.rows.length),
  ).toEqual([0, 0]);
  const model = items[1].review.model;
  const point = model.sheet.anchors.find((a) => a.links[0].ruleId === '3')!.id;
  const local = commitGradeEdit(
    state,
    previewGradeEdit(model, point, { mode: 'base', scope: 'only', size: '38', value: { x: 7 } }),
  );
  const edited = applyWorkspacePattern(fixture, local);
  const conflicts = select(edited, local);
  expect(() => planRevisions(local, edited, conflicts)).toThrow(/Resolve/);
  expect(local.grading?.sheets).toHaveLength(1);
  const row = conflicts[1].review.rows[0];
  conflicts[1].choices.set('38', new Map(row.conflicts.map((c) => [c.index, 'local' as const])));
  const combined = planRevisions(local, edited, conflicts).next;
  expect(
    select(applyWorkspacePattern(fixture, combined), combined).map(
      (i) => pointValues(i.review.model, point).get('38')?.x,
    ),
  ).toEqual([4.5, 7]);
});
it('combines two new cuts from one DXF and prevents double assignment', async () => {
  const { fixture, state } = await pairSetup();
  const cuts = await readCutSources([new File([twoPieceDxf('52')], '52.dxf')]);
  const select = (same: boolean) =>
    fixture.pieces.map(({ pieceId }) => {
      const model = readPieceGrading(fixture, state, pieceId);
      const set = assignContourSources(model, cuts);
      set.files[0].scale = 1;
      set.files[0].position = 'drawn';
      if (same) set.files[0].cuts.forEach((c, i) => (c.use = i === 0));
      return { review: reviewContourSet(model, set), choices: new Map() };
    });
  const result = planRevisions(state, fixture, select(false));
  expect(result.next.grading?.sheets.map((s) => s.sizes.includes('52'))).toEqual([true, true]);
  expect(() => planRevisions(state, fixture, select(true))).toThrow(/already assigned/);
});
