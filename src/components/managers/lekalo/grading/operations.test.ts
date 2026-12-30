import { beforeAll, describe, expect, it } from 'vitest';
import { makeShirtGradedDxf } from '../export-pattern';
import { checkGradedCuts } from './cut-check';
import { inspectionHints } from './inspection-hints';
import { readShirtDraftProject } from '../draft-project';
import { readShirtPatternSource } from '../pattern-source';
import { makeShirtProjectDownload, readShirtProjectArchive } from '../export-project';
import {
  applyWorkspacePattern,
  copyWorkspacePatternPiece,
  copyWorkspacePatternLayer,
  syncSymmetryContours,
  workspacePatternSchema,
  type WorkspacePatternGeometry,
} from '../workspace-pieces';
import { saveGradeSheet, gradeSheetFor } from './document';
import {
  gradeScene,
  gradeReadings,
  gradeSpan,
  overlappingSizes,
  pointTrace,
  gradePreset,
} from './view';
import { previewPointCommand } from './point-command';
import { configureHeights, addHeightCell } from './height-series';
import { previewMeasurement, type FitContext } from './fit-measurement';
import {
  fittingChoices,
  fittingIssue,
  fittingSpan,
  fittingHeight,
  pairedSizes,
  moveOrbit,
} from './comparison';
import {
  measurementChoices,
  measurementChecks,
  measurementTarget,
  measureCut,
  measurementGap,
  splitMeasurement,
} from './measurement';
import {
  pomOutlineAnchor,
  makePomParts,
  emptyMeasurementSpec,
  type ShirtPom,
} from '../points-of-measure';
import { gradeRun, gridLabel, seriesOf } from './height-grid';
import { gradeReference, gradeTargets, gradeValue } from './rules';
import { exportRuleSet, reviewRuleSet } from './rule-catalog';
import {
  applyRule,
  assignmentOf,
  catalogOf,
  detachRule,
  previewRule,
  ruleDifferences,
  saveRuleVersion,
} from './rule-library';
import { checkGradeDependencies, previewDependencies, previewLink } from './inheritance';
import { dependencyOrder } from './dependency-graph';
import { previewLayerGrades } from './linked-layer';
import { previewFacing, facingEdges } from './derived-facing';
import { planFacingGeometry, facingPatternPiece, facingSourceEdges } from '../facing-geometry';
import { gradeFusing, previewFusing } from './fusing';
import { previewAllowance } from './allowance';
import { AllowanceMatchRequired } from './allowance-match';
import { allowanceVertices } from './allowance-rule';
import { allowanceLayout } from '../seam-allowance';
import { projectShirtInterfacing } from '../interfacing';
import { joinTurn, previewSmooth } from './smooth';
import { markOverlay, markPreview, pathStation } from './marks';
import { lineBounds, moveInternal, rigidLine } from './internal';
import { internalRulers, internalRoute, pickInternal } from './internal-ruler';
import { unstacked } from './stack';
import { alongRun } from './front-ruler';
import { applyShirtDarts, type ShirtDart } from '../darts';
import { applyShirtPieceEdits, shirtPieceDimensions } from '../piece-edits';
import { assertContourPreview, saveContourChange } from './contour-change';
import { toPieceFraction } from '../pattern-marks';
import { applyShirtFasteners, type ShirtFastener } from '../fasteners';
import {
  openHardware,
  hardwareDraft,
  gradeHardware,
  removeHardware,
  checkChangedHardwareCuts,
} from './hardware';
import { dartDefaults, drillDart } from './dart';
import type { GradeArtwork } from '../fixture';
import {
  changeReach,
  influenceGuide,
  openInfluence,
  projectReach,
  reachLimit,
  reachLocation,
  setInfluence,
} from './influence';
import { localDirection, previewDirection, type DirectionSettings } from './direction';
import { assignSizeGroup, changeSizeGroup, detachSizeGroup, groupMembers } from './groups';
import { cellRange, pastedCells, previewBatch, type Batch } from './batch';
import { changeSeriesSize, rebaseSeries, toggleStepBreak } from './size-change';
import { recoverPath, sampleNodes } from '../desk-path';
import { buildSeries, seriesIntervals, blendMeasured } from './series';
import { gradeArtwork, hasArtwork, priorOutlines } from './layers';
import { openGraphic, editGraphic, projectGraphics, saveGraphic } from './graphics';
import { closestSegment, pointAlongCut, releaseGradePoint, vertexChoices } from './stations';
import {
  addGradeCopies,
  insertGradePoint,
  prepareGradePoint,
  bindGradePoint,
  bindingRepairs,
  commitGradeEdit,
  pointValues,
  previewGradeEdit,
  readPieceGrading,
  type PieceGrading,
} from './operations';

let draft: Awaited<ReturnType<typeof readShirtDraftProject>>;
const outline = [
  [0, 0],
  [80, 0],
  [120, 0],
  [120, 100],
  [0, 100],
].map(([x, y]) => ({ x, y }));
const start: WorkspacePatternGeometry = {
  removed: [],
  pieces: [{ id: 'p', name: 'Front', outline }],
};
const order = ['XS', 'S', 'M', 'L', 'XL'];
const current = (state: WorkspacePatternGeometry) => applyWorkspacePattern(draft.fixture, state);
const read = (state: WorkspacePatternGeometry) => readPieceGrading(current(state), state, 'p');
const change = (x: number) =>
  ({ size: 'L', mode: 'base', scope: 'outward', value: { x } }) as const;

beforeAll(async () => {
  draft = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000075',
    size: 'M',
    name: 'Grade rules',
  });
});

function created() {
  let state = addGradeCopies(start, read(start), order);
  for (const [id, index] of [
    ['A', 0],
    ['B', 2],
    ['C', 3],
  ] as const) {
    state = saveGradeSheet(state, bindGradePoint(read(state), 'M', index, id));
  }
  return state;
}

async function roundtrip(geometry: WorkspacePatternGeometry) {
  const fixture = current(geometry);
  const { blob } = await makeShirtProjectDownload(fixture, draft.source, {
    placements: fixture.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
      pieceId,
      sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
      translationM: positionM,
      rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
    })),
    editable: { draftName: 'Grade rules', geometry, edits: {}, seams: [] },
  });
  return readShirtProjectArchive(new File([blob], 'grade.zip'));
}

describe('measurement review', () => {
  it('solves the measured length of a shaped arc, keeps its opposite point, and reopens it', async () => {
    const state = created();
    const model = read(state);
    const ctx: FitContext = {
      source: draft.fixture,
      fixture: model.fixture,
      model,
      selected: 'B',
      size: 'L',
      choice: { side: 'before', key: 'ab', label: 'A–B' },
    };
    const moves = [{ point: 'B', axis: 'chord' as const, weight: 1 }];
    const plan = previewMeasurement(ctx, 128, moves);
    expect(plan.before.mm).toBeCloseTo(120);
    expect(plan.after.mm).toBeCloseTo(128, 4);
    expect(plan.shifts[0].x).toBeCloseTo(8, 4);
    expect(model.rings.get('L')!.anchors.get('B')!.x).toBe(120);
    const next = commitGradeEdit(state, plan.draft);
    const restored = read((await roundtrip(next)).editable.geometry);
    expect(gradeReadings(gradeScene(restored), 'B').lengths.get('L')!.before.mm).toBeCloseTo(
      128,
      4,
    );
    expect(pointValues(restored, 'A').get('L')).toEqual({ x: 0, y: 0 });
    for (const k of order.filter((s) => s !== 'L'))
      expect(restored.rings.get(k)?.outline).toEqual(model.rings.get(k)?.outline);
    expect(() => previewMeasurement({ ...ctx, size: 'M' }, 128, moves)).toThrow(/editable/);
    expect(() =>
      previewMeasurement({ ...ctx, stack: { kind: 'xy', anchor: 'B' } }, 128, moves),
    ).toThrow(/editable/);
    expect(() => previewMeasurement({ ...ctx, lock: 'y' }, 128, moves)).toThrow(/unlocked/);
    expect(() => previewMeasurement(ctx, 110, [{ ...moves[0], axis: 'vertical' }])).toThrow();
    expect(() => commitGradeEdit({ ...state }, plan.draft)).toThrow(/project changed/);
    const bent = {
      ...state,
      pieces: state.pieces.map((p) => ({
        ...p,
        grades: { ...p.grades, L: p.grades!.L.map((at, i) => (i === 1 ? { ...at, y: -22 } : at)) },
      })),
    };
    const source = read(bent);
    const curved = previewMeasurement(
      { ...ctx, model: source, fixture: source.fixture },
      139,
      moves,
    );
    expect(curved.after.mm).toBeCloseTo(139, 4);
    expect(Math.abs(curved.shifts[0].x - (139 - curved.before.mm))).toBeGreaterThan(0.1);
  });
  it('distinguishes a garment target from measured geometry and never grades across heights', () => {
    const state = configureHeights(read(created()), 170, [170, 176]);
    const extra = addHeightCell(read(state), 'L', 176);
    const model = read(extra.state);
    const fixture = model.fixture;
    const shape = fixture.pieces.find((p) => p.pieceId === 'p')!;
    const pins = [outline[0], outline[2]].map((p) => pomOutlineAnchor(fixture, shape, 'cut', p));
    const pom: ShirtPom = {
      id: 'width',
      code: 'W',
      name: 'Width',
      parts: makePomParts(fixture, pins, 'horizontal', false),
    };
    const scene = gradeScene(model);
    const readings = gradeReadings(scene, 'B');
    const choices = measurementChoices([pom], 'p', 'B', readings.lengths.get('M'));
    expect(choices).toHaveLength(3);
    expect(measureCut(fixture, scene, readings, choices[0], 'M')?.mm).toBeCloseTo(120);
    expect(measureCut(fixture, scene, readings, choices[1], 'M')?.mm).toBeCloseTo(
      readings.lengths.get('M')!.before.mm,
    );
    expect(measureCut(fixture, scene, readings, choices[0], '')).toBeUndefined();
    const target = (key: string) =>
      measurementTarget(fixture, emptyMeasurementSpec, pom, model.sheet, key);
    expect(target('M')).toBeUndefined();
    pom.specMm = { M: 120 };
    pom.grade = { type: 'linear', baseSize: 'M', stepMm: 5 };
    expect(target('L')).toBe(125);
    expect(target(extra.key)).toBeUndefined();
    pom.specMm[extra.key] = 129;
    expect(target(extra.key)).toBe(129);
    pom.lowerMm = 3;
    pom.upperMm = 8;
    const check = () =>
      measurementChecks(model, fixture, emptyMeasurementSpec, scene, readings, choices[0], 'L');
    expect(check().map((r) => r.key)).toEqual(order);
    expect(check().find((r) => r.key === 'L')).toMatchObject({
      actual: 120,
      target: 125,
      gap: { change: 5, within: false },
    });
    expect(check().find((r) => r.key === 'S')?.gap?.within).toBe(true);
    delete pom.specMm.M;
    expect(target('M')).toBeUndefined();
    expect(check().find((r) => r.key === 'M')?.gap).toBeUndefined();
    expect(target('L')).toBe(125);
    const vertical = gradeScene({ ...model, gridAxis: 'height' });
    const heights = measurementChecks(
      model,
      fixture,
      emptyMeasurementSpec,
      vertical,
      readings,
      choices[0],
      'S',
    );
    expect(heights.map((r) => r.key)).toEqual(['S', '']);
    expect(heights[1]).toMatchObject({ label: '176', issue: 'EMPTY', selectable: false });
    expect(fittingChoices(vertical, extra.key, [...order, extra.key]).map((o) => o.key)).toEqual([
      'L',
    ]);
  });
  it('does not compare different ends, or stale points, as the same measured cut', () => {
    const model = read(created());
    const scene = gradeScene(model);
    const readings = gradeReadings(scene, 'B');
    const cut = measurementChoices([], 'p', 'B', readings.lengths.get('M'))[0];
    const other = readings.lengths.get('L')!;
    other.before = { ...other.before, id: 'C' };
    const rows = measurementChecks(
      { ...model, stale: new Set(['XL']) },
      model.fixture,
      emptyMeasurementSpec,
      scene,
      readings,
      cut,
      'M',
    );
    expect(rows.find((r) => r.key === 'L')).toMatchObject({
      issue: 'CHECK ENDS',
      selectable: false,
    });
    expect(rows.find((r) => r.key === 'XL')).toMatchObject({
      issue: 'CHECK POINTS',
      selectable: false,
    });
    expect(rows.find((r) => r.key === 'M')?.actual).toBeCloseTo(120);
    expect(rows.every((r) => !r.gap)).toBe(true);
    const span = rows.find((r) => r.key === 'M')!.cut!;
    const entry = { size: 'M', fixture: model.fixture };
    const shifted = (p: { x: number; y: number }) => ({ x: p.x - 30, y: p.y + 45 });
    const moved = {
      mm: span.mm,
      outline: span.outline.map(shifted).reverse(),
      points: span.points.map(shifted),
    };
    const focus = { piece: 'p', cut: { label: 'A–B', sizes: new Map([['M', moved]]) } };
    expect(fittingSpan(entry, focus)?.points).toEqual(span.points);
    expect(fittingSpan({ ...entry, issue: 'Recheck.' }, focus)).toBeUndefined();
    moved.outline[0].x += 2;
    expect(fittingSpan(entry, focus)).toBeUndefined();
    const renamed = {
      ...scene,
      sheet: { ...scene.sheet, rows: [{ size: 'L', sourceSize: '46' }] },
    };
    expect(fittingChoices(renamed, 'L', ['46', 'M'])).toEqual([
      { key: 'M', source: 'M', label: 'M' },
      { key: 'L', source: '46', label: 'L' },
    ]);
  });
  it('respects asymmetric tolerances, protects shares and accounts for physical copies', () => {
    const gap = measurementGap(500, 510, { lowerMm: 3, upperMm: 11 });
    expect(gap).toEqual({ change: 10, within: false });
    expect(measurementGap(520, 510, { lowerMm: 3, upperMm: 11 }).within).toBe(true);
    expect(measurementGap(510, 510).within).toBeUndefined();
    expect(() => measurementGap(500, -1)).toThrow();
    const parts = [
      { weight: 60, factor: 1, locked: false },
      { weight: 40, factor: 1, locked: false },
    ];
    expect(splitMeasurement(gap.change, parts).pieces.map((p) => p.perPiece)).toEqual([6, 4]);
    parts[0].factor = 2;
    parts[1].locked = true;
    const plan = splitMeasurement(10, parts);
    expect(plan.pieces.map((p) => p.perPiece)).toEqual([3, 0]);
    expect(plan.remaining).toBe(4);
    expect(splitMeasurement(-10, parts).remaining).toBe(-4);
    expect(() => splitMeasurement(1, [])).toThrow();
  });
});

describe('size and height grid', () => {
  const prepare = () => configureHeights(read(created()), 170, [188, 170, 176, 182]);
  const atHeight = (s: WorkspacePatternGeometry) => ({ ...read(s), gridAxis: 'height' as const });
  it('keeps breaks specific to the axis and extends only the original size run', () => {
    let state = prepare();
    for (const size of ['M', 'L', 'XL']) state = addHeightCell(read(state), size, 176).state;
    state = addHeightCell(read(state), 'XL', 182).state;
    const model = read(state);
    expect(gradePreset(model.sheet, 'LH176', 'base + active')).toEqual(['M', 'LH176']);
    const stopped = read(toggleStepBreak(model, 'XLH176'));
    expect(gradeTargets(stopped.sheet, 'LH176', 'outward')).toEqual(['LH176']);
    expect(gradeTargets(seriesOf(atHeight(stopped.workspace)), 'XLH176', 'outward')).toEqual([
      'XLH176',
      'XLH182',
    ]);
    const both = atHeight(toggleStepBreak(atHeight(stopped.workspace), 'XLH182'));
    expect(gradeTargets(seriesOf(both), 'XLH176', 'outward')).toEqual(['XLH176']);
    const extended = read(buildSeries(both, [...both.sheet.sizes, 'XXL'], 'extend'));
    expect(extended.sheet.rows.find((r) => r.size === 'XXL')?.derived).toMatchObject({
      from: 'L',
      to: 'XL',
    });
  });
  it('checks the actual height of a saved rule even when the code is reused', () => {
    const first = addHeightCell(read(prepare()), 'M', 176);
    const saved = saveRuleVersion(read(first.state), 'B', 'Shoulder', 'Shirt');
    const version = saved.grading!.library!.rules[0].versions[0];
    expect(ruleDifferences(read(first.state), 'B', version).every((o) => !o.changed)).toBe(true);
    const other = addHeightCell(read(prepare()), 'M', 182, 'M', first.key);
    expect(() => ruleDifferences(read(other.state), 'B', version)).toThrow(/Different height/);
  });
  it('adds just M/176, preserves other cells and restores the sparse grid from ZIP', async () => {
    const before = prepare();
    const prior = read(before);
    expect(prior.sheet.sizes).toEqual(order);
    const first = addHeightCell(prior, 'M', 176);
    const model = atHeight(first.state);
    expect(first.key).toBe('MH176');
    expect(gradeRun(seriesOf(model), first.key).keys).toEqual(['M', 'MH176', '', '']);
    expect(model.rings.has('MH182')).toBe(false);
    expect(gridLabel(model.sheet, 'M')).toBe('M/170');
    const move = previewGradeEdit(model, 'B', {
      size: first.key,
      mode: 'step',
      scope: 'outward',
      value: { y: -8 },
    });
    expect(move.targets).toEqual(['MH176']);
    const state = commitGradeEdit(first.state, move);
    const restored = atHeight((await roundtrip(state)).editable.geometry);
    expect(restored.sheet.heightGrid).toEqual(model.sheet.heightGrid);
    expect(pointValues(restored, 'B').get(first.key)?.y).toBeCloseTo(-8);
    for (const key of order)
      expect(restored.rings.get(key)?.outline).toEqual(prior.rings.get(key)?.outline);
    expect(restored.rings.has('MH182')).toBe(false);
    expect(pointValues(model, 'B').get(first.key)?.y).toEqual(0);
    expect(read(before).sheet.sizes).toEqual(order);
  });
  it('keeps each axis independent, stops at a hole and integrates batch steps in height order', () => {
    const first = addHeightCell(read(prepare()), 'M', 188);
    const second = addHeightCell(read(first.state), 'M', 176);
    const third = addHeightCell(read(second.state), 'L', 176);
    const model = atHeight(third.state);
    const byHeight = seriesOf(model);
    expect(gradeReference(byHeight, third.key, 'step')).toBe('L');
    expect(gradeReference(model.sheet, third.key, 'step')).toBe('MH176');
    expect(gradeTargets(byHeight, second.key, 'outward')).toEqual(['MH176']);
    expect(gradeValue(byHeight, pointValues(model, 'B'), first.key, 'step')).toBeUndefined();
    expect(() =>
      previewGradeEdit(model, 'B', { ...change(1), size: first.key, mode: 'step' }),
    ).toThrow(/adjacent/);
    expect(
      pointTrace(gradeScene(model), model.sheet.sizes, 'B', first.key).at(-1)?.from,
    ).toBeUndefined();
    const batch: Batch = {
      points: ['B'],
      cells: [{ size: second.key, axis: 'x' }],
      operation: 'paste',
      unit: 'mm',
      text: '2\n3',
      mode: 'base',
    };
    expect(() => pastedCells(byHeight, batch)).toThrow(/range/);
    expect(pastedCells(byHeight, { ...batch, text: '2\n\n3' }).map((c) => c.size)).toEqual([
      'MH176',
      'MH188',
    ]);
    const full = addHeightCell(model, 'M', 182);
    const active = atHeight(full.state);
    const preview = previewBatch(active, { ...batch, mode: 'step', text: '2\n3\n4' });
    const result = read(commitGradeEdit(full.state, preview));
    const values = pointValues(result, 'B');
    expect(['MH176', 'MH182', 'MH188', 'LH176', 'M'].map((k) => values.get(k)?.x)).toEqual([
      2, 5, 9, 0, 0,
    ]);
    expect(gradeReference(result.sheet, 'LH176', 'step')).toBe('MH176');
    expect(gradeValue(result.sheet, values, 'LH176', 'step')?.x).toBe(-2);
  });
  it('copies the actual graded size, keeps bindings and checks deletions and grid collisions', () => {
    const start = prepare();
    const altered = commitGradeEdit(start, previewGradeEdit(read(start), 'B', change(5)));
    const m = read(altered);
    const { state, key } = addHeightCell(m, 'L', 176);
    const next = read(state);
    expect(pointValues(next, 'B').get(key)?.x).toBe(5);
    expect(next.rings.get(key)?.outline).toEqual(m.rings.get('L')?.outline);
    expect(() => configureHeights(next, 170, [170, 182])).toThrow(/used height/);
    expect(() => addHeightCell(next, 'L', 176)).toThrow(/empty/);
    expect(() => addHeightCell(next, 'L', 182, 'M')).toThrow(/same size/);
    expect(() => addHeightCell(next, 'L', 182, 'L', 'XS')).toThrow(/already exists/);
    expect(() => changeSeriesSize(next, 'L')).toThrow(/other heights/);
    const renamed = read(changeSeriesSize(next, 'L', 'Large'));
    expect(gridLabel(renamed.sheet, key)).toBe('Large/176');
    expect(read(changeSeriesSize(renamed, key)).sheet.heightGrid?.cells).toEqual([]);
  });
});

describe('versioned rule library', () => {
  const second = (s: WorkspacePatternGeometry) => readPieceGrading(current(s), s, 'q');
  const value = (m: ReturnType<typeof read>, id: string, size = 'L') =>
    pointValues(m, id).get(size)?.x;
  const assign = (
    model: ReturnType<typeof read>,
    pieceId: string,
    point: string,
    mode: 'link' | 'copy',
  ) => previewRule(model, catalogOf(model).rules[0], 1, [{ pieceId, point }], mode).next;
  function linked() {
    const seed = created();
    const init = commitGradeEdit(seed, previewGradeEdit(read(seed), 'B', change(5)));
    const withPiece = { ...init, pieces: [...init.pieces, { id: 'q', name: 'Back', outline }] };
    let s = addGradeCopies(withPiece, second(withPiece), order);
    s = saveGradeSheet(s, bindGradePoint(second(s), 'M', 0, 'P'));
    s = saveGradeSheet(s, bindGradePoint(second(s), 'M', 2, 'Q'));
    s = saveRuleVersion(read(s), 'B', 'Elbow', 'Shirt');
    s = assign(second(s), 'q', 'Q', 'link');
    return assign(read(s), 'p', 'C', 'copy');
  }
  it('pins copies and links in ZIP, reviews two pieces at once, keeps or replaces a local size', async () => {
    let s = linked();
    expect(value(second(s), 'Q')).toBeCloseTo(5);
    expect(value(read(s), 'C')).toBeCloseTo(5);
    s = commitGradeEdit(s, previewGradeEdit(second(s), 'Q', { ...change(7), scope: 'only' }));
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(9)));
    s = saveRuleVersion(read(s), 'B', 'Elbow', 'Shirt', true);
    const loaded = (await roundtrip(s)).editable.geometry;
    const m = read(loaded);
    const { rules, assignments } = catalogOf(m);
    expect(rules[0].versions).toHaveLength(2);
    expect(assignments.map((a) => a.version)).toEqual([1, 1, 1]);
    expect(() => previewRule(m, rules[0], 2, assignments, 'update')).toThrow(/linked/);
    const links = assignments.filter((a) => a.mode === 'link');
    const plan = previewRule(m, rules[0], 2, links, 'update');
    expect(value(second(loaded), 'Q', 'XL')).toBeCloseTo(5);
    const updated = applyRule(loaded, plan);
    expect(value(second(updated), 'Q', 'XL')).toBeCloseTo(9);
    expect(value(second(updated), 'Q')).toBeCloseTo(7);
    expect(value(read(updated), 'C')).toBeCloseTo(5);
    expect(assignmentOf(read(updated), 'C')?.target).toMatchObject({ mode: 'copy', version: 1 });
    expect(assignmentOf(second(updated), 'Q')?.target.version).toBe(2);
    const local = plan.rows.find((r) => r.target.point === 'Q')!.cells.find((c) => c.keep)!;
    expect(local).toMatchObject({ local: true, size: 'L' });
    const reset = previewRule(m, rules[0], 2, links, 'update', new Map([[local.key, false]]));
    expect(value(second(reset.next), 'Q')).toBeCloseTo(9);
    expect(() => applyRule(updated, reset)).toThrow(/changed/);
    const detached = detachRule(second(updated), links[1]);
    expect(value(second(detached), 'Q')).toBeCloseTo(7);
    expect(assignmentOf(second(detached), 'Q')).toBeUndefined();
  });
  it('protects the Stack anchor when a separate piece link would override the selected version', () => {
    let s = linked();
    s = commitGradeEdit(
      s,
      previewLink(second(s), 'follow', [
        {
          lead: { pieceId: 'p', point: 'B', size: 'L' },
          follow: { pieceId: 'q', point: 'Q', size: 'L' },
          transform: 'xy',
        },
      ]),
    );
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'A', change(8)));
    s = saveRuleVersion(read(s), 'A', 'Elbow', 'Shirt', true);
    const m = second(s),
      { rules, assignments } = catalogOf(m);
    const targets = assignments.filter((a) => a.mode === 'link');
    expect(() =>
      previewRule(m, rules[0], 2, targets, 'update', new Map(), { kind: 'xy', anchor: 'Q' }),
    ).toThrow(/Conflicting grade link/);
    expect(value(second(s), 'Q')).toBeCloseTo(5);
    expect(value(second(previewRule(m, rules[0], 2, targets, 'update').next), 'Q')).toBeCloseTo(8);
  });
  it('exchanges garment sets without geometry and refuses diverging histories', () => {
    const seed = linked();
    const origin = catalogOf(read(seed));
    const local = commitGradeEdit(seed, previewGradeEdit(read(seed), 'B', change(11)));
    const revised = saveRuleVersion(read(local), 'B', 'Elbow', 'Shirt', true);
    const other = saveRuleVersion(read(revised), 'A', 'Cuff', 'Coat');
    const file = exportRuleSet(catalogOf(read(other)), 'shirt');
    expect(file).not.toContain('pieceId');
    expect(file).not.toContain('Cuff');
    const empty = reviewRuleSet({ rules: [], assignments: [] }, file);
    expect(empty.catalog.assignments).toEqual([]);
    expect(empty.changes).toEqual([{ name: 'Elbow', from: 0, to: 2 }]);
    const update = reviewRuleSet(origin, file);
    expect(update.changes).toEqual([{ name: 'Elbow', from: 1, to: 2 }]);
    expect(update.catalog.assignments).toEqual(origin.assignments);
    expect(reviewRuleSet(update.catalog, file).changes).toEqual([]);
    expect(reviewRuleSet(update.catalog, exportRuleSet(origin, 'Shirt')).catalog).toEqual(
      update.catalog,
    );
    const conflict = JSON.parse(file);
    conflict.rules[0].versions[0].offsets[0].x += 0.1;
    expect(() => reviewRuleSet(origin, JSON.stringify(conflict))).toThrow(/history/);
    expect(() => reviewRuleSet(origin, file.replace('"mm"', '"in"'))).toThrow(/millimetres/);
    expect(origin.rules[0].versions).toHaveLength(1);
  });
  it('previews combined displacements, refuses locked writes, duplicate rules and missing sizes', () => {
    const s = linked();
    const model = read(s);
    const rule = catalogOf(model).rules[0];
    expect(() => saveRuleVersion(model, 'B', 'elbow', 'Shirt')).toThrow(/already exists/);
    expect(() => saveRuleVersion(model, 'B', 'Elbow', 'Shirt', true)).toThrow(/already has/);
    const targets = [
      { pieceId: 'p', point: 'A' },
      { pieceId: 'q', point: 'P' },
    ];
    const plan = previewRule(model, rule, 1, targets, 'link');
    expect(value(read(plan.next), 'A')).toBeCloseTo(5);
    expect(value(second(plan.next), 'P')).toBeCloseTo(5);
    expect(value(read(s), 'A')).toBeCloseTo(0);
    const locked = read(saveGradeSheet(s, { ...second(s).sheet, locked: ['L'] }));
    expect(() => previewRule(locked, catalogOf(locked).rules[0], 1, targets, 'link')).toThrow(
      /Protected/,
    );
    const missing = read(changeSeriesSize(model, 'L', 'L1'));
    expect(() => ruleDifferences(missing, 'B', rule.versions[0])).toThrow(/missing sizes/);
    expect(() => previewRule(model, rule, 1, [targets[0], targets[0]], 'link')).toThrow(
      /Duplicate/,
    );
    const broken = structuredClone(s);
    broken.grading!.library!.assignments[0].version = 12;
    expect(workspacePatternSchema.safeParse(broken).success).toBe(false);
  });
});

describe('PNG print grading', () => {
  const png = {
    fileName: 'Label.png',
    sha256: 'c'.repeat(64),
    imageUrl: 'blob:test',
    placement: {
      name: 'Label',
      widthMm: 32,
      heightMm: 16,
      xMm: 0,
      yMm: 0,
      rotationDeg: 0,
      flipX: false,
      flipY: false,
      repeat: false,
    },
  };
  it('stores placement without a URL, follows the native anchor across Stack, edit, archive and rename', async () => {
    const model = read(created());
    const e = editGraphic(
      { ...openGraphic(model, 'L', png), anchor: 'B', xMm: '12,5' },
      'widthMm',
      '40',
    );
    expect(e.heightMm).toBe('20');
    const result = projectGraphics(gradeScene(model), model, png, e);
    expect(result.rows.get('L')?.at).toEqual({ x: 72.5, y: 50 });
    const state = saveGraphic(e, result.draft!);
    expect(JSON.stringify(state)).not.toContain('blob:test');
    const loaded = read((await roundtrip(state)).editable.geometry);
    expect(() => releaseGradePoint(loaded, 'B', 'L')).toThrow(/graphic/);
    const edit = previewGradeEdit(loaded, 'B', change(10));
    const preview = projectGraphics(
      gradeScene(loaded, { kind: 'xy', anchor: 'B' }, edit),
      loaded,
      png,
    );
    expect(preview.rows.get('L')?.at).toEqual({ x: 82.5, y: 50 });
    const changed = read(commitGradeEdit(loaded.workspace, edit));
    const renamed = read(changeSeriesSize(changed, 'L', 'Large'));
    const restored = projectGraphics(gradeScene(renamed), renamed, png);
    expect(restored.rows.get('Large')?.at).toEqual({ x: 82.5, y: 50 });
    expect(restored.rows.get('M')?.at).toEqual({ x: 60, y: 50 });
    expect(renamed.sheet.prints?.[0].placement.widthMm).toBe(40);
  });
  it('rejects stale sources, locked rows, missing anchors and out-of-cut graphics, supports explicit repeat', () => {
    const m = read(created()),
      e = openGraphic(m, 'L', png);
    const draft = (over: Partial<typeof e>) =>
      projectGraphics(gradeScene(m), m, png, { ...e, ...over });
    const edge = saveGraphic(e, draft({ xMm: '-70', anchor: 'B' }).draft!);
    expect(() => commitGradeEdit(edge, previewGradeEdit(read(edge), 'B', change(-20)))).toThrow(
      /outside/,
    );
    expect(draft({ widthMm: '0' }).draft).toBeUndefined();
    expect(draft({ anchor: 'missing' }).errors.get('L')).toMatch(/anchor/);
    expect(draft({ xMm: '50' }).rows.get('L')?.clipped).toBe(true);
    expect(draft({ xMm: '200' }).draft).toBeUndefined();
    expect(draft({ xMm: '200', repeat: true }).draft?.placement.repeat).toBe(true);
    const state = saveGraphic(e, draft({}).draft!);
    const saved = read(state);
    for (const source of [
      undefined,
      { ...png, sha256: 'd'.repeat(64) },
      { ...png, placement: { ...png.placement, rotationDeg: 20 } },
    ]) {
      const next = openGraphic(saved, 'L', source);
      expect(projectGraphics(gradeScene(saved), saved, source, next).errors.get('L')).toMatch(
        /changed/,
      );
      expect(saveGraphic(next).grading?.sheets[0].prints).toBeUndefined();
    }
    const locked = read(saveGradeSheet(state, { ...saved.sheet, locked: ['L'] }));
    expect(() => saveGraphic(openGraphic(locked, 'L', png))).toThrow(/Protected/);
  });
});

describe('shared size groups', () => {
  it('creates graded sewing from a cut only by choice, follows point edits and keeps an independent seam after ZIP', async () => {
    const model = read(created());
    const m = previewAllowance(model, 'L', { master: 'cut', mm: 10 });
    expect(model.fixture.gradeArtwork?.get('p')?.get('L')?.sewing).toBeUndefined();
    const sewing = (m: typeof model) => m.fixture.gradeArtwork!.get('p')!.get('L')!.sewing!;
    const east = (m: typeof model) => Math.max(...sewing(m).map((p) => p.x));
    expect(east(m.layer!)).toBeCloseTo(110);
    expect(Math.max(...sewing(m.layer!).map((p) => p.y))).toBeCloseTo(90);
    expect(() => previewAllowance(model, 'M', { master: 'cut', mm: 5 })).toThrow(/unlocked/);
    expect(() => previewAllowance(model, 'L', { master: 'cut', mm: 70 })).toThrow();
    expect(() =>
      previewAllowance(model, 'L', {
        master: 'sewing',
        profile: { defaultMm: 5, edges: [], corners: [] },
      }),
    ).toThrow(/No sewing/);
    let s = commitGradeEdit(model.workspace, m);
    const trial = previewDependencies(previewGradeEdit(read(s), 'B', change(12)));
    s = commitGradeEdit(s, trial);
    const moved = read(s);
    expect(trial.sewingPreview?.get('L')).toEqual(sewing(moved));
    expect(east(moved)).toBeGreaterThan(110);
    s = commitGradeEdit(s, previewAllowance(moved, 'L', { master: 'independent' }));
    s = (await roundtrip(s)).editable.geometry;
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(18)));
    expect(sewing(read(s))).toEqual(sewing(moved));
    expect(() => commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(-18)))).toThrow(
      /independent sewing/,
    );
    expect(read(s).fixture.gradeArtwork?.get('p')?.get('XL')?.sewing).toBeUndefined();
  });
  it('retains matched mitres across a new cut and ZIP, refusing a split or unverified anchor', async () => {
    const source = read(created());
    const model = read(
      commitGradeEdit(source.workspace, previewAllowance(source, 'L', { master: 'cut', mm: 10 })),
    );
    const profile = { defaultMm: 15, edges: [], corners: [] };
    const edit = previewAllowance(model, 'L', { master: 'sewing', profile });
    expect(edit.allowancePreview?.matched).toBe(3);
    expect(pointValues(model, 'B').get('L')).toEqual({ x: 0, y: 0 });
    const saved = read((await roundtrip(commitGradeEdit(model.workspace, edit))).editable.geometry);
    expect(saved.stale.size).toBe(0);
    expect(pointValues(saved, 'B').get('L')).toEqual({ x: 5, y: -5 });
    expect(pointValues(saved, 'B').get('XL')).toEqual({ x: 0, y: 0 });
    const net = saved.fixture.gradeArtwork!.get('p')!.get('L')!.sewing!;
    const corners = allowanceLayout(allowanceVertices(net)).corners;
    const clip = (x: number, y: number) =>
      previewAllowance(saved, 'L', {
        master: 'sewing',
        profile: {
          ...profile,
          corners: [
            { kind: 'clip', at: corners.find((c) => c.point.x === x && c.point.y === y)!.at },
          ],
        },
      });
    expect(() => clip(110, 10)).toThrow(/verified sewing corner.*B/);
    const other = clip(10, 90);
    expect(other.layer!.rings.get('L')!.outline.length).toBeGreaterThan(4);
    expect(pointValues(other.layer!, 'C').get('L')).toEqual({ x: 5, y: 5 });
    const middle = read(saveGradeSheet(model.workspace, bindGradePoint(model, 'M', 1, 'mid')));
    expect(() => previewAllowance(middle, 'L', { master: 'sewing', profile })).toThrow(
      /verified sewing corner.*mid/,
    );
  });
  it.each(['clip', 'square', 'round'] as const)(
    'explicitly picks either end of a %s allowance corner and retains its witness across ZIP',
    async (kind) => {
      const initial = read(created());
      const source = read(
        saveGradeSheet(initial.workspace, {
          ...initial.sheet,
          anchors: initial.sheet.anchors.map((a) =>
            a.id !== 'B'
              ? a
              : {
                  ...a,
                  links: a.links.map((l) => (l.size !== 'L' ? l : { ...l, ruleId: 'shared' })),
                },
          ),
        }),
      );
      const model = read(
        commitGradeEdit(source.workspace, previewAllowance(source, 'L', { master: 'cut', mm: 10 })),
      );
      const net = model.fixture.gradeArtwork!.get('p')!.get('L')!.sewing!;
      const corners = allowanceLayout(allowanceVertices(net)).corners;
      const at = (y: number) => corners.find((c) => c.point.x === 110 && c.point.y === y)!.at;
      const choice = {
        master: 'sewing' as const,
        profile: {
          defaultMm: 15,
          edges: [],
          corners: [
            { at: at(10), kind },
            { at: at(90), kind },
          ],
        },
      };
      const original = JSON.stringify(model.workspace);
      const review = (() => {
        try {
          previewAllowance(model, 'L', choice);
        } catch (e) {
          if (e instanceof AllowanceMatchRequired) return e;
          throw e;
        }
        throw Error('Expected two choices');
      })();
      expect(review.corners.map((c) => c.anchor)).toEqual(['B', 'C']);
      const [b, c] = review.corners;
      const picks = new Map([['B', b.ends[0]]]);
      const preview = () => previewAllowance(model, 'L', choice, undefined, { review, picks });
      expect(preview).toThrow(AllowanceMatchRequired);
      picks.set('C', b.ends[1]);
      expect(preview).toThrow(/changed/);
      picks.set('C', c.ends[1]);
      expect(() =>
        previewAllowance(
          model,
          'L',
          { ...choice, profile: { ...choice.profile, defaultMm: 12 } },
          undefined,
          { review, picks },
        ),
      ).toThrow(/changed/);
      expect(() =>
        previewAllowance(read(model.workspace), 'L', choice, undefined, { review, picks }),
      ).toThrow(/changed/);
      for (const end of b.ends) {
        picks.set('B', end);
        const edit = preview();
        const zip = await roundtrip(commitGradeEdit(model.workspace, edit));
        const saved = read(zip.editable.geometry);
        expect(saved.stale.size).toBe(0);
        expect(saved.rings.get('L')!.anchors.get('B')).toMatchObject(end);
        expect(saved.rings.get('L')!.anchors.get('C')).toMatchObject(c.ends[1]);
        const checkLink = (grade: PieceGrading) => {
          expect(
            grade.sheet.anchors.find((a) => a.id === 'B')!.links.find((l) => l.size === 'L'),
          ).toMatchObject({
            source: 'confirmed',
            ruleId: 'shared',
            exception: true,
            at: end,
          });
        };
        checkLink(saved);
        const west = allowanceLayout(allowanceVertices(net)).edges.find((e) =>
          e.points.every((p) => p.x === 10),
        )!;
        const otherEdge = previewAllowance(saved, 'L', {
          ...choice,
          profile: { ...choice.profile, edges: [{ from: west.from, to: west.to, mm: 13 }] },
        });
        checkLink(otherEdge.layer!);
        expect(otherEdge.layer!.rings.get('L')!.anchors.get('C')).toEqual(c.ends[1]);
        expect(() =>
          previewAllowance(saved, 'L', {
            ...choice,
            profile: { ...choice.profile, defaultMm: 16 },
          }),
        ).toThrow(AllowanceMatchRequired);
        expect(saved.rings.get('XL')!.outline).toEqual(model.rings.get('XL')!.outline);
        const mitre = previewAllowance(saved, 'L', {
          master: 'sewing',
          profile: { defaultMm: 15, edges: [], corners: [] },
        });
        expect(pointValues(mitre.layer!, 'B').get('L')).toEqual({ x: 5, y: -5 });
      }
      expect(JSON.stringify(model.workspace)).toBe(original);
    },
  );
  it('preserves imported sewing, recalculates an unbound cut, retains an edge and corner profile on rename', async () => {
    const state = addGradeCopies(start, read(start), order);
    const model = read(state);
    const sewing = [
      { x: 10, y: 10 },
      { x: 110, y: 10 },
      { x: 110, y: 90 },
      { x: 10, y: 90 },
    ];
    const fixture = {
      ...model.fixture,
      gradeArtwork: new Map([['p', new Map([['L', { sewing }]])]]),
    };
    const native = readPieceGrading(fixture, state, 'p');
    const layout = allowanceLayout(allowanceVertices(sewing));
    const { from, to } = layout.edges[1];
    const profile = {
      defaultMm: 10,
      edges: [{ from, to, mm: 18 }],
      corners: [{ at: from, kind: 'clip' as const }],
    };
    const preview = previewAllowance(native, 'L', { master: 'sewing', profile });
    const cut = preview.layer!.rings.get('L')!.outline;
    expect(Math.max(...cut.map((p) => p.x))).toBeCloseTo(128);
    expect(cut.length).toBeGreaterThan(4);
    expect(native.rings.get('L')?.outline).toEqual(outline);
    const after = commitGradeEdit(state, preview);
    const changed = changeSeriesSize(read(after), 'L', 'Large');
    const restored = read((await roundtrip(changed)).editable.geometry);
    expect(restored.fixture.gradeArtwork?.get('p')?.get('Large')?.sewing).toEqual(sewing);
    expect(restored.rings.get('Large')?.outline).toEqual(cut);
    const bound = read(created());
    expect(() =>
      previewAllowance({ ...bound, fixture }, 'L', { master: 'sewing', profile }),
    ).toThrow(/matched/);
  });
  const facingAt = (size: string) => ({ size, sourceSize: size });
  function withFacing(sewn = false) {
    let s = created();
    if (sewn)
      s = {
        ...s,
        pieces: s.pieces.map((p) => ({
          ...p,
          sewing: [
            { x: 5, y: 5 },
            { x: 115, y: 5 },
            { x: 115, y: 95 },
            { x: 5, y: 95 },
          ],
        })),
      };
    const f = current(s);
    const reference = facingSourceEdges(f, 'p').find(
      (e) => Math.abs(e.lengthMm - (sewn ? 110 : 120)) < 0.001,
    )!.reference;
    const plan = planFacingGeometry(f, {
      pieceId: 'p',
      reference,
      widthMm: 30,
      allowanceMm: 8,
      trimStartMm: 10,
      trimEndMm: 20,
      side: 'inside',
    });
    return { ...s, pieces: [...s.pieces, facingPatternPiece(f, 'p', plan, 'f', 'Facing')] };
  }
  it('rebuilds facing cuts and sewing on an edited edge, preserves local size decisions and ZIP history', async () => {
    let s: WorkspacePatternGeometry = withFacing();
    const plan = previewFacing(get(s, 'f'), 'link', ['L', 'XL'].map(facingAt));
    expect(plan.layer?.sheet.sizes).toEqual(['M', 'L', 'XL']);
    expect(s.pieces[1].grades).toBeUndefined();
    s = commitGradeEdit(s, plan);
    const lengths = () => get(s, 'f').sheet.rows.map((r) => r.facing?.length);
    expect(lengths()).toEqual([90, 90]);
    s = commitGradeEdit(s, previewFacing(get(s, 'f'), 'freeze', [facingAt('XL')]));
    s = (await roundtrip(s)).editable.geometry;
    const edit = previewDependencies(previewGradeEdit(read(s), 'B', change(40)));
    expect(edit.others?.[0].targets).toEqual(['L']);
    s = commitGradeEdit(s, edit);
    checkGradeDependencies(current(s), s);
    expect(lengths()).toEqual([130, 90]);
    const result = get(s, 'f');
    const ys = result.rings.get('L')!.outline.map((p) => p.y);
    expect(Math.min(...ys)).toBeCloseTo(-8);
    expect(Math.max(...ys)).toBeCloseTo(38);
    const sewing = gradeArtwork(current(s), 'f', 'M').get('L')?.sewing;
    expect(sewing?.[0]).toEqual({ x: 10, y: 0 });
    expect(sewing?.at(-1)).toEqual({ x: 10, y: 30 });
    s = commitGradeEdit(s, previewFacing(result, 'resume', [facingAt('XL')]));
    expect(lengths()).toEqual([130, 130]);
    const locked = saveGradeSheet(s, { ...get(s, 'f').sheet, locked: ['L'] });
    expect(() => previewDependencies(previewGradeEdit(read(locked), 'B', change(18)))).toThrow(
      /Protected/,
    );
    s = commitGradeEdit(s, previewFacing(get(s, 'f'), 'unlink', [facingAt('L')]));
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(5)));
    expect(lengths()).toEqual([130, 95]);
    checkGradeDependencies(current(s), s);
  });
  it('keeps facing source and child sizes independent through rename and a protected removal', () => {
    let s: WorkspacePatternGeometry = withFacing();
    s = commitGradeEdit(s, previewFacing(get(s, 'f'), 'link', [facingAt('L')]));
    s = changeSeriesSize(read(s), 'L', 'Large');
    s = changeSeriesSize(get(s, 'f'), 'L', '48');
    s = commitGradeEdit(
      s,
      previewGradeEdit(read(s), 'B', { ...change(12), size: 'Large', scope: 'only' }),
    );
    checkGradeDependencies(current(s), s);
    const child = get(s, 'f');
    expect(child.sheet.rows[0].facing).toMatchObject({ sourceSize: 'Large', length: 102 });
    const locked = saveGradeSheet(s, { ...child.sheet, locked: ['48'] });
    expect(() => changeSeriesSize(read(locked), 'Large')).toThrow(/Protected/);
    const away = previewGradeEdit(read(locked), 'C', {
      ...change(2),
      size: 'Large',
      scope: 'only',
    });
    const next = commitGradeEdit(locked, away);
    checkGradeDependencies(current(next), next);
    s = changeSeriesSize(read(s), 'Large');
    expect(get(s, 'f').sheet.rows[0].facing?.state).toBe('detached');
    expect(get(s, 'f').rings.get('48')?.outline).toEqual(child.rings.get('48')?.outline);
  });
  it('keeps reversed trims on the chosen size and asks to rematch a changed frozen edge', async () => {
    let s: WorkspacePatternGeometry = withFacing();
    const pick = { size: 'L', sourceSize: 'XL' };
    const edge = { start: 2, end: 0, reverse: true };
    s = commitGradeEdit(s, previewFacing(get(s, 'f'), 'link', [{ ...pick, edge }]));
    const face = () => get(s, 'f').sheet.rows[0].facing!;
    expect(face()).toMatchObject({ ...edge, manual: true, sourceSize: 'XL' });
    expect(face().sewing[0]).toEqual({ x: 110, y: 0 });
    s = commitGradeEdit(s, previewFacing(get(s, 'f'), 'freeze', [pick]));
    s = (await roundtrip(s)).editable.geometry;
    s = commitGradeEdit(
      s,
      previewGradeEdit(read(s), 'B', { ...change(20), size: 'XL', scope: 'only' }),
    );
    expect(() => previewFacing(get(s, 'f'), 'resume', [pick])).toThrow(/Confirm/);
    s = commitGradeEdit(s, previewFacing(get(s, 'f'), 'resume', [{ ...pick, edge }]));
    expect(face().sewing[0]).toEqual({ x: 130, y: 0 });
    expect(face().length).toBe(110);
    checkGradeDependencies(current(s), s);
  });
  it('requires explicit sewing interval and never substitutes the cut for a missing seam', () => {
    const s = withFacing(true);
    expect(() => previewFacing(get(s, 'f'), 'link', [facingAt('L')])).toThrow(
      /Missing graded sewing/,
    );
    const seam = [
      { x: 4, y: 4 },
      { x: 118, y: 4 },
      { x: 118, y: 96 },
      { x: 4, y: 96 },
    ];
    const fixture = {
      ...current(s),
      gradeArtwork: new Map([['p', new Map([['L', { sewing: seam }]])]]),
    };
    const model = readPieceGrading(fixture, s, 'f');
    expect(() => previewFacing(model, 'link', [facingAt('L')])).toThrow(/Confirm/);
    const edge = facingEdges(seam)[0].edge;
    const proposal = previewFacing(model, 'link', [{ ...facingAt('L'), edge }]);
    expect(proposal.layer?.sheet.rows[0].facing?.length).toBeCloseTo(84);
    const f = proposal.layer!.fixture;
    const invalid = {
      ...f,
      gradeArtwork: new Map([['p', new Map([['L', { sewing: seam.toReversed() }]])]]),
    };
    expect(() => checkGradeDependencies(invalid, proposal.layer!.workspace)).toThrow(/changed/);
  });
  it('projects native fusing in material coordinates, shows changes and refuses missing holes or net contours', () => {
    const m = read(created());
    const scene = gradeScene(m);
    const base = projectShirtInterfacing({ article: 'K', insetMm: 0 }, outline, 2);
    const inspect = (item: typeof base, s = scene) =>
      gradeFusing({ ...m.fixture, authoredInterfacings: new Map([['p', item]]) }, s, new Map())!;
    expect(gradeFusing(m.fixture, scene, new Map())).toBeUndefined();
    expect(inspect(base).rows.get('L')?.areaMm2).toBeCloseTo(12000);
    const trial = inspect(
      base,
      gradeScene(m, { kind: 'xy', anchor: 'A' }, previewGradeEdit(m, 'B', change(10))),
    );
    expect(trial.rows.get('L')!.areaMm2).toBeGreaterThan(12000);
    expect(trial.rows.get('M')?.areaMm2).toBeCloseTo(12000);
    const hole = inspect({ ...base, source: { holes: [outline] } });
    expect(hole.errors.get('L')).toMatch(/holes/);
    expect(hole.rows.has('L')).toBe(false);
    const net = projectShirtInterfacing({ article: 'K', insetMm: 0, insetNet: true }, outline, 1, {
      sewing: outline,
    });
    expect(inspect(net).errors.get('L')).toMatch(/sewing/);
  });
  it('previews a local fusing inset without changing quantity or neighbouring sizes and restores inheritance after ZIP', async () => {
    const m = read(created());
    const base = projectShirtInterfacing({ article: 'K', insetMm: 0 }, outline, 2);
    const material = { ...m.fixture, authoredInterfacings: new Map([['p', base]]) };
    const changeInset = (model: typeof m, size: string, insetMm?: number) =>
      previewFusing(
        model,
        material,
        gradeScene(model),
        new Map(),
        size,
        insetMm === undefined ? undefined : { net: false, insetMm },
      );
    const draft = changeInset(m, 'L', 10);
    const inspect = (model: typeof m) => gradeFusing(material, gradeScene(model), new Map())!;
    expect(draft.fusingNote).toContain('120.00 cm² → 80.00 cm²');
    expect(inspect(draft.layer!).rows.get('L')?.areaMm2).toBeCloseTo(8000);
    expect(inspect(draft.layer!).rows.get('XL')?.areaMm2).toBeCloseTo(12000);
    expect(inspect(draft.layer!).quantity).toBe(2);
    expect(inspect(m).rules.size).toBe(0);
    expect(() => changeInset(m, 'M', 5)).toThrow(/unlocked/);
    expect(() => changeInset(m, 'L', 101)).toThrow();
    expect(() =>
      previewFusing(m, material, gradeScene(m), new Map(), 'L', { net: true, insetMm: 0 }),
    ).toThrow(/sewing/);
    const state = commitGradeEdit(m.workspace, draft);
    const restored = read((await roundtrip(state)).editable.geometry);
    const large = read(changeSeriesSize(restored, 'L', 'Large'));
    expect(inspect(large).rows.get('Large')?.areaMm2).toBeCloseTo(8000);
    expect(() =>
      changeInset(
        read(saveGradeSheet(large.workspace, { ...large.sheet, locked: ['Large'] })),
        'Large',
        3,
      ),
    ).toThrow(/unlocked/);
    const revised = {
      ...material,
      authoredInterfacings: new Map([['p', { ...base, article: 'Z' }]]),
    };
    expect(gradeFusing(revised, gradeScene(large), new Map())?.errors.get('Large')).toMatch(
      /changed/,
    );
    const reset = changeInset(large, 'Large');
    expect(
      inspect(read(commitGradeEdit(large.workspace, reset))).rows.get('Large')?.areaMm2,
    ).toBeCloseTo(12000);
  });
  it('uses the size-specific sewing for net fusing and changes strip width only on the chosen size', () => {
    const model = read(created());
    const scene = gradeScene(model);
    const inside = (d: number) => [
      { x: d, y: d },
      { x: 120 - d, y: d },
      { x: 120 - d, y: 100 - d },
      { x: d, y: 100 - d },
    ];
    const art = new Map([['L', { sewing: inside(10) }]]);
    const material = (base: ReturnType<typeof projectShirtInterfacing>) => ({
      ...model.fixture,
      authoredInterfacings: new Map([['p', base]]),
    });
    const net = material(
      projectShirtInterfacing({ article: 'N', insetMm: 0 }, outline, 2, { sewing: inside(5) }),
    );
    const change = previewFusing(model, net, scene, art, 'L', { net: true, insetMm: 0 });
    expect(change.fusingNote).toContain('120.00 cm² → 80.00 cm²');
    expect(() => previewFusing(model, net, scene, art, 'XL', { net: true, insetMm: 0 })).toThrow(
      /sewing/,
    );
    const strip = material(
      projectShirtInterfacing(
        { article: 'S', insetMm: 0, shape: { mode: 'strip', widthMm: 5, edges: [] } },
        outline,
        1,
      ),
    );
    const wider = previewFusing(model, strip, scene, art, 'L', {
      net: false,
      insetMm: 0,
      widthMm: 10,
    });
    const zones = gradeFusing(strip, gradeScene(wider.layer!), art)!;
    expect(zones.rows.get('L')!.areaMm2).toBeGreaterThan(zones.rows.get('XL')!.areaMm2);
    expect(zones.rows.get('XL')!.areaMm2).toBeCloseTo(zones.rows.get('M')!.areaMm2);
    expect(() =>
      previewFusing(model, strip, scene, art, 'L', { net: false, insetMm: 0 }),
    ).toThrow();
  });
  it('copies a newly created lining with proven base translation and follows graded anchors after ZIP', async () => {
    let s = created();
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(6)));
    const layer = copyWorkspacePatternLayer(current(s), 'p', 'Lining', 'under');
    s = { ...s, pieces: [...s.pieces, layer] };
    const preview = previewLayerGrades(get(s, layer.id));
    expect(s.pieces[1].grades).toBeUndefined();
    expect(preview.layer?.sheet.sizes).toEqual(order);
    expect(preview.dependencies?.rules).toHaveLength(12);
    expect(() => commitGradeEdit({ ...s }, preview)).toThrow(/changed/);
    s = commitGradeEdit(s, preview);
    expect(getB(s, layer.id)?.x).toBe(6);
    expect(() => previewLayerGrades(get(s, layer.id))).toThrow(/existing/);
    s = (await roundtrip(s)).editable.geometry;
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(11)));
    expect(getB(s, layer.id)?.x).toBe(11);
    checkGradeDependencies(current(s), s);
    const parent = read(s).rings.get('L')!.outline;
    const child = get(s, layer.id).rings.get('L')!.outline;
    for (let i = 0; i < parent.length; i++) {
      expect(parent[i].x - parent[0].x).toBeCloseTo(child[i].x - child[0].x, 9);
      expect(parent[i].y).toBeCloseTo(child[i].y, 9);
    }
    const shape = previewGradeEdit(read(s), 'B', { ...change(11), scope: 'only' });
    shape.changes.set(
      'L',
      parent.map((p, i) => (i === 1 ? { ...p, y: p.y + 2 } : p)),
    );
    const curve = previewDependencies(shape);
    expect(curve.others?.[0].changes.get('L')?.[1].y).toBe(2);
    s = commitGradeEdit(s, curve);
    s = commitGradeEdit(
      s,
      previewGradeEdit(get(s, layer.id), 'B', { ...change(9), scope: 'only' }),
    );
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(13)));
    expect(getB(s, layer.id, 'L')?.x).toBe(9);
    expect(getB(s, layer.id, 'XL')?.x).toBe(13);
    expect(get(s, layer.id).rings.get('L')!.outline[1].y).toBe(2);
    checkGradeDependencies(current(s), s);
  });
  it('rejects a reshaped native layer even when station count and source ID still match', () => {
    const s = created(),
      layer = copyWorkspacePatternLayer(current(s), 'p', 'Over', 'over');
    const reshaped = {
      ...layer,
      outline: layer.outline.map((p, i) => (i === 1 ? { ...p, y: p.y + 3 } : p)),
    };
    expect(() =>
      previewLayerGrades(get({ ...s, pieces: [...s.pieces, reshaped] }, layer.id)),
    ).toThrow(/differs/);
  });
  function multi() {
    const state = created();
    return {
      ...state,
      pieces: [
        ...state.pieces,
        ...['back', 'pocket'].map((id) => ({
          id,
          name: id,
          outline: outline.map((p) => ({ ...p, x: p.x + 24 })),
        })),
      ],
    };
  }
  const assigned = () =>
    assignSizeGroup(
      read(multi()),
      'Shell',
      new Map([
        ['back', 'graded'],
        ['pocket', 'fixed'],
      ]),
    );
  const get = (state: WorkspacePatternGeometry, id: string) =>
    readPieceGrading(current(state), state, id);
  it('adds the same height to grouped pieces without duplicating fixed pocket geometry', () => {
    const grid = configureHeights(read(assigned()), 170, [170, 176, 182]);
    const first = addHeightCell(read(grid), 'L', 176);
    const back = get(first.state, 'back');
    const pocket = get(first.state, 'pocket');
    expect(back.rings.get(first.key)?.outline).toEqual(back.rings.get('L')!.outline);
    expect(pocket.sheet.heightGrid).toEqual(back.sheet.heightGrid);
    expect(pocket.sheet.constant).toEqual({ missing: [] });
    expect(pocket.sheet.rows.some((r) => r.size === first.key)).toBe(false);
  });
  const edge = (a: string, b: string, size = 'L') => ({
    lead: { pieceId: a, point: 'B', size },
    follow: { pieceId: b, point: 'B', size },
    transform: 'xy' as const,
  });
  function linkedPieces() {
    let s = assignSizeGroup(
      read(multi()),
      'Shell',
      new Map([
        ['back', 'graded'],
        ['pocket', 'graded'],
      ]),
    );
    for (const id of ['back', 'pocket']) {
      s = saveGradeSheet(s, bindGradePoint(get(s, id), 'M', 0, 'A'));
      s = saveGradeSheet(s, bindGradePoint(get(s, id), 'M', 2, 'B'));
      s = saveGradeSheet(s, bindGradePoint(get(s, id), 'M', 3, 'C'));
    }
    return s;
  }
  it('fits a two-piece garment via both live contours, protects shares and remeasures the next POM', () => {
    const state = linkedPieces();
    const model = read(state);
    const fixture = model.fixture;
    const parts = ['p', 'back'].flatMap((id) => {
      const piece = fixture.pieces.find((p) => p.pieceId === id)!;
      const pins = [0, 2].map((i) =>
        pomOutlineAnchor(fixture, piece, 'cut', piece.contours[0].vertices[i].pointMm),
      );
      return makePomParts(fixture, pins, 'horizontal', false);
    });
    const pom: ShirtPom = { id: 'width', code: 'W', name: 'Width', parts };
    const ctx: FitContext = {
      source: draft.fixture,
      fixture,
      model,
      selected: 'B',
      size: 'L',
      choice: { key: 'width', label: 'Width', pom },
    };
    const moves = [60, 40].map((weight) => ({ weight, point: 'B', axis: 'horizontal' as const }));
    const plan = previewMeasurement(ctx, 250, moves, [
      pom,
      { ...pom, id: 'front', code: 'F', parts: parts.slice(0, 1) },
    ]);
    expect(plan.after.mm).toBeCloseTo(250, 4);
    expect(plan.impacts[0].to).toBeCloseTo(126, 4);
    const next = commitGradeEdit(state, plan.draft);
    expect(pointValues(read(next), 'B').get('L')!.x).toBeCloseTo(6, 4);
    expect(pointValues(get(next, 'back'), 'B').get('L')!.x).toBeCloseTo(4, 4);
    const locked = saveGradeSheet(state, { ...get(state, 'back').sheet, locked: ['L'] });
    const other = read(locked);
    const protectedCtx = { ...ctx, model: other, fixture: other.fixture };
    expect(() => previewMeasurement(protectedCtx, 250, moves)).toThrow(/redistribute/);
    const single = previewMeasurement(protectedCtx, 250, [moves[0], { ...moves[1], weight: 0 }]);
    expect(single.after.segments[0].mm).toBeCloseTo(130);
    expect(single.after.segments[1].mm).toBeCloseTo(120);
  });
  const getB = (s: WorkspacePatternGeometry, id: string, size = 'L') =>
    pointValues(get(s, id), 'B').get(size);
  it('links explicit unequal sizes, preserves a matching simultaneous edit and detaches only the requested source', () => {
    let s = linkedPieces();
    const ab = edge('p', 'back');
    ab.lead.size = 'XL';
    const second = edge('p', 'back', 'S');
    s = commitGradeEdit(s, previewLink(get(s, 'back'), 'follow', [ab, second]));
    const parent = read(s);
    const child = readPieceGrading(parent.fixture, s, 'back');
    const joined = previewDependencies({
      ...previewGradeEdit(parent, 'B', { ...change(5), size: 'XL' }),
      others: [previewGradeEdit(child, 'B', { ...change(5), scope: 'only' })],
    });
    expect(joined.dependencies?.locals).toEqual([]);
    s = commitGradeEdit(s, joined);
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', { ...change(7), size: 'XL' }));
    expect(getB(s, 'back')?.x).toBe(7);
    expect(getB(s, 'back', 'XL')?.x).toBe(0);
    s = commitGradeEdit(s, previewLink(get(s, 'back'), 'unlink', [ab, second]));
    expect(s.grading?.dependencies).toBeUndefined();
    expect(getB(s, 'back')?.x).toBe(7);
  });
  it('keeps links relative to the project size when the two rule bases differ', () => {
    let s = linkedPieces();
    s = commitGradeEdit(
      s,
      previewGradeEdit(read(s), 'B', { ...change(2), size: 'S', scope: 'only' }),
    );
    s = commitGradeEdit(
      s,
      previewGradeEdit(get(s, 'back'), 'B', { ...change(3), size: 'XL', scope: 'only' }),
    );
    s = commitGradeEdit(s, previewLink(get(s, 'back'), 'follow', [edge('p', 'back')]));
    s = rebaseSeries(read(s), 'S');
    s = rebaseSeries(get(s, 'back'), 'XL');
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', { ...change(6), scope: 'only' }));
    expect(getB(s, 'p')?.x).toBe(6);
    expect(getB(s, 'back')?.x).toBe(5);
    expect(get(s, 'back').rings.get('L')?.anchors.get('B')?.x).toBe(152);
    checkGradeDependencies(current(s), s);
  });
  it('propagates through a chain in one preview, keeps per-size exceptions and resumes after ZIP', async () => {
    const ab = edge('p', 'back'),
      bc = edge('back', 'pocket');
    let s = linkedPieces();
    s = commitGradeEdit(s, previewLink(get(s, 'pocket'), 'follow', [bc]));
    s = commitGradeEdit(s, previewLink(get(s, 'back'), 'follow', [ab, edge('p', 'back', 'XL')]));
    const move = previewDependencies(previewGradeEdit(read(s), 'B', change(8)));
    expect(move.others?.map((o) => o.model.sheet.pieceId)).toEqual(['back', 'pocket']);
    s = commitGradeEdit(s, move);
    checkGradeDependencies(current(s), s);
    expect(getB(s, 'pocket')).toEqual({ x: 8, y: 0 });
    const edit = previewDependencies(
      previewGradeEdit(get(s, 'back'), 'B', { ...change(4), scope: 'only' }),
    );
    expect(edit.dependencies?.locals).toEqual([ab.follow]);
    s = commitGradeEdit(s, edit);
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(10)));
    s = (await roundtrip(s)).editable.geometry;
    expect(getB(s, 'back', 'XL')?.x).toBe(10);
    expect(getB(s, 'pocket')?.x).toBe(4);
    s = commitGradeEdit(s, previewLink(get(s, 'back'), 'resume', [ab]));
    expect(getB(s, 'pocket')?.x).toBe(10);
    s = commitGradeEdit(s, previewLink(get(s, 'pocket'), 'unlink', [bc]));
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(14)));
    expect(getB(s, 'pocket')?.x).toBe(10);
    checkGradeDependencies(current(s), s);
  });
  it('keeps the existing gap on X and independent Y, rejects stale, locked, cyclic and ambiguous assignments', () => {
    let s = linkedPieces();
    const ab = { ...edge('p', 'back'), transform: 'x' as const },
      bc = edge('back', 'pocket');
    s = commitGradeEdit(s, previewGradeEdit(get(s, 'back'), 'B', change(3)));
    s = commitGradeEdit(s, previewLink(get(s, 'back'), 'keep', [ab]));
    s = commitGradeEdit(
      s,
      previewGradeEdit(get(s, 'back'), 'B', { ...change(0), value: { y: 2 } }),
    );
    expect(s.grading?.dependencies?.[0].local).toBeUndefined();
    s = commitGradeEdit(s, previewLink(get(s, 'pocket'), 'follow', [bc]));
    expect(() => previewLink(read(s), 'follow', [edge('pocket', 'p')])).toThrow(/cycle/i);
    expect(
      workspacePatternSchema.safeParse({
        ...s,
        symmetryLinks: [{ a: 'p', b: 'pocket', sewing: false }],
      }).success,
    ).toBe(false);
    expect(workspacePatternSchema.safeParse({ ...s, removed: ['back'] }).success).toBe(false);
    expect(
      workspacePatternSchema.safeParse({
        ...s,
        pieces: s.pieces.map((p) =>
          p.id === 'p' ? { ...p, layer: { sourceId: 'back', side: 'under' } } : p,
        ),
      }).success,
    ).toBe(false);
    expect(() => previewLink(get(s, 'back'), 'follow', [ab])).toThrow(/Unlink/);
    expect(() => dependencyOrder([ab, bc], [{ a: 'p', b: 'pocket' }])).toThrow(/cycle/i);
    expect(() => dependencyOrder([ab], [], [{ id: 'p', layer: { sourceId: 'back' } }])).toThrow(
      /cycle/i,
    );
    expect(() => releaseGradePoint(read(s), 'B', 'L')).toThrow();
    const locked = saveGradeSheet(s, { ...get(s, 'pocket').sheet, locked: ['L'] });
    expect(() => commitGradeEdit(locked, previewGradeEdit(read(locked), 'B', change(6)))).toThrow(
      /Protected/,
    );
    expect(getB(locked, 'back')).toEqual({ x: 3, y: 2 });
    const stale = structuredClone(s);
    stale.grading!.dependencies![0].offset!.x = 6;
    expect(() => checkGradeDependencies(current(stale), stale)).toThrow(/inherited/);
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', change(6)));
    expect(getB(s, 'pocket')).toEqual({ x: 9, y: 2 });
    checkGradeDependencies(current(s), s);
  });
  it('tracks a renamed source, handles reflection and releases a removed size without moving its former follower', () => {
    let s = linkedPieces();
    const ab = { ...edge('p', 'back'), transform: 'flip x' as const };
    s = commitGradeEdit(s, previewLink(get(s, 'back'), 'follow', [ab]));
    s = changeSeriesSize(read(s), 'L', 'Large');
    expect(s.grading?.dependencies?.[0].lead.size).toBe('Large');
    s = commitGradeEdit(s, previewGradeEdit(read(s), 'B', { ...change(4), size: 'Large' }));
    expect(getB(s, 'back')).toEqual({ x: -4, y: 0 });
    const locked = saveGradeSheet(s, { ...get(s, 'back').sheet, locked: ['L'] });
    expect(() => changeSeriesSize(read(locked), 'Large')).toThrow(/Protected/);
    s = changeSeriesSize(read(s), 'Large');
    expect(s.grading?.dependencies).toEqual([]);
    expect(getB(s, 'back')?.x).toBe(-4);
  });
  const pair: ShirtFastener = {
    id: 'button-1',
    name: 'Front',
    diameterMm: 10,
    holeAngle: 0,
    a: { pieceId: 'p', point: { x: 0.5, y: 0.5 } },
    b: { pieceId: 'back', point: { x: 0.5, y: 0.5 } },
  };
  it('stores both sides of one button in a single grading rule and survives ZIP, size changes and release', async () => {
    const state = assigned(),
      model = read(state),
      fixture = applyShirtFasteners(current(state), [pair]);
    const e = openHardware(model, 'L', pair, pair.id);
    e.a.x = '12,5';
    e.b.x = '-5';
    e.angle = '90';
    e.length = '15';
    const result = hardwareDraft(e, fixture, [pair]);
    expect(result.a.glyph.at).toEqual({ x: 72.5, y: 50 });
    expect(result.b.glyph.pts).toEqual([
      { x: 79, y: 42.5 },
      { x: 79, y: 57.5 },
    ]);
    expect(state.grading?.fasteners).toBeUndefined();
    expect(result.state.grading?.fasteners?.length).toBe(1);
    const loaded = (await roundtrip(result.state)).editable.geometry;
    expect(gradeHardware(get(loaded, 'back'), fixture, [pair]).glyphs[0]).toEqual(result.b.glyph);
    const renamed = changeSizeGroup(read(loaded), { action: 'rename', size: 'L', next: 'Large' });
    expect(renamed.grading?.fasteners?.[0].b.size).toBe('Large');
    const entry = openHardware(get(renamed, 'back'), 'Large', pair, pair.id);
    expect(entry.a.x).toBe('12.5');
    expect(entry.coupled).toBe(false);
    expect(removeHardware(entry).grading?.fasteners).toBeUndefined();
    expect(gradeHardware(read(loaded), fixture, [{ ...pair, diameterMm: 15 }]).errors[0]).toMatch(
      /changed/,
    );
    expect(gradeHardware(read(loaded), fixture, []).errors).toHaveLength(1);
    expect(() =>
      markPreview(
        model,
        gradeScene(model),
        gradeArtwork(fixture, 'p', 'M'),
        { size: 'L', kind: 'drills', index: 0 },
        { mode: 'xy', offset: { x: 0, y: 0 } },
      ),
    ).toThrow(/Fasteners/);
  });
  it('requires an explicit drill match and does not silently rebind an edited target by index', () => {
    const state = assigned();
    const fixture = applyShirtFasteners(current(state), [pair]);
    function withDrill(workspace: WorkspacePatternGeometry, x: number) {
      const base = current(workspace);
      const features = gradeArtwork(fixture, 'p', 'M').get('M')!.features!;
      const target = {
        features: { ...features, drills: [{ ...features.drills[0], at: { x, y: 50 } }] },
      };
      return readPieceGrading(
        { ...base, gradeArtwork: new Map([['p', new Map([['L', target]])]]) },
        workspace,
        'p',
      );
    }
    const e = openHardware(withDrill(state, 60), 'L', pair, pair.id);
    expect(() => hardwareDraft(e, fixture, [pair])).toThrow(/Match a drill/);
    e.a.match = '0';
    const result = hardwareDraft(e, fixture, [pair]);
    expect(result.rule.a.match?.at).toEqual({ x: 60, y: 50 });
    const changed = withDrill(result.state, 61);
    expect(gradeHardware(changed, fixture, [pair]).errors[0]).toMatch(/Target drill changed/);
    const reopen = openHardware(changed, 'L', pair, pair.id);
    expect(() => hardwareDraft(reopen, fixture, [pair])).toThrow(/Target drill changed/);
    expect(removeHardware(reopen).grading?.fasteners).toBeUndefined();
  });
  it('guards a changed partner cut outside the rule editor', () => {
    const state = assigned(),
      before = current(state);
    const next = hardwareDraft(
      openHardware(read(state), 'L', pair, pair.id),
      applyShirtFasteners(before, [pair]),
      [pair],
    ).state;
    const after = current(next);
    expect(() => checkChangedHardwareCuts(before, after, next)).not.toThrow();
    const grades = new Map(after.gradeContours);
    grades.set('back', new Map([['L', outline.map((q) => ({ ...q, x: q.x + 80 }))]]));
    expect(() =>
      checkChangedHardwareCuts(before, { ...after, gradeContours: grades }, next),
    ).toThrow(/HOLE crosses/);
    grades.delete('back');
    expect(() =>
      checkChangedHardwareCuts(before, { ...after, gradeContours: grades }, next),
    ).toThrow(/Remove the fastener/);
  });
  it('checks both cuts, real buttonhole footprint, length and partner locks before changing either side', () => {
    const state = assigned(),
      model = read(state),
      fixture = applyShirtFasteners(current(state), [pair]);
    const e = openHardware(model, 'L', pair, pair.id);
    expect(() => hardwareDraft({ ...e, length: '7' }, fixture, [pair])).toThrow(/shorter/);
    expect(() => hardwareDraft({ ...e, b: { ...e.b, x: '56' } }, fixture, [pair])).toThrow(/HOLE/);
    expect(() => hardwareDraft({ ...e, a: { ...e.a, y: '-46' } }, fixture, [pair])).toThrow(
      /BUTTON/,
    );
    const locked = saveGradeSheet(state, { ...get(state, 'back').sheet, locked: ['L'] });
    expect(() => hardwareDraft({ ...e, model: read(locked) }, fixture, [pair])).toThrow(
      /Protected/,
    );
    const first = hardwareDraft(e, fixture, [pair]).state;
    const other = { ...pair, id: 'button-2' };
    expect(() =>
      hardwareDraft(openHardware(read(first), 'L', other, other.id), fixture, [pair, other]),
    ).toThrow(/overlap/);
    const protectedState = saveGradeSheet(first, { ...get(first, 'back').sheet, locked: ['L'] });
    expect(() => removeHardware(openHardware(read(protectedState), 'L', pair, pair.id))).toThrow(
      /Protected/,
    );
    expect(first.grading?.fasteners).toHaveLength(1);
  });
  it('matches pasted rows by size across pieces and rejects conflicting steps, mirrored duplicates and locked members', () => {
    let state = assigned();
    for (const i of [0, 2, 3])
      state = saveGradeSheet(state, bindGradePoint(get(state, 'back'), 'M', i, 'Q' + i));
    state = detachSizeGroup(get(state, 'back'));
    state = buildSeries(get(state, 'back'), ['XS', 'S', 'M', 'L', 'L2', 'XL'], 'copy');
    const batch: Batch = {
      points: ['B'],
      across: new Map([['back', ['Q2', 'Q0']]]),
      mode: 'base',
      operation: 'paste',
      cells: [{ size: 'L', axis: 'x' }],
      text: '3\t-1\n7\t2',
      unit: 'mm',
    };
    const edit = previewBatch(read(state), batch);
    expect(edit.others?.[0].affected?.get('L')).toEqual(['Q2', 'Q0']);
    const changed = commitGradeEdit(state, edit);
    for (const id of ['Q2', 'Q0']) {
      const values = pointValues(get(changed, 'back'), id);
      expect(values.get('XL')).toEqual({ x: 7, y: 2 });
      expect(values.get('L2')).toEqual({ x: 0, y: 0 });
    }
    expect(pointValues(read(changed), 'B').get('L')).toEqual({ x: 3, y: -1 });
    expect(() => previewBatch(read(state), { ...batch, mode: 'step' })).toThrow(/matching step/);
    const locked = saveGradeSheet(state, { ...get(state, 'back').sheet, locked: ['XL'] });
    expect(() => previewBatch(read(locked), batch)).toThrow(/back.*Locked/i);
    expect(() =>
      previewBatch(read(state), { ...batch, across: new Map([['pocket', ['Q2']]]) }),
    ).toThrow(/Fixed/);
    const linked = { ...state, symmetryLinks: [{ a: 'p', b: 'back', sewing: false }] };
    expect(() => previewBatch(read(linked), batch)).toThrow(/Already included/);
    expect(() => commitGradeEdit(locked, edit)).toThrow(/changed/);
    expect(pointValues(read(state), 'B').get('L')!.x).toEqual(0);
    const onlyOther = commitGradeEdit(
      changed,
      previewBatch(read(changed), { ...batch, across: new Map([['back', ['Q3']]]) }),
    );
    expect(pointValues(get(onlyOther, 'back'), 'Q3').get('XL')).toEqual({ x: 7, y: 2 });
  });
  it('assigns the size order without copying front geometry, preserves local rules and detaches', () => {
    const grouped = workspacePatternSchema.parse(assigned());
    expect(groupMembers(read(grouped))).toHaveLength(3);
    expect(get(grouped, 'back').rings.get('L')!.outline[0].x).toBe(24);
    const edited = commitGradeEdit(grouped, previewGradeEdit(read(grouped), 'B', change(5)));
    expect(get(edited, 'back').rings.get('L')!.outline[2].x).toBe(144);
    const renamed = changeSizeGroup(read(edited), { action: 'rename', size: 'XL', next: 'XXL' });
    expect(get(renamed, 'back').rings.has('XXL')).toBe(true);
    expect(pointValues(read(renamed), 'B').get('XXL')!.x).toBe(5);
    const rebased = changeSizeGroup(read(renamed), { action: 'base', size: 'L' });
    for (const id of ['p', 'back', 'pocket']) expect(get(rebased, id).sheet.base).toBe('L');
    const detached = detachSizeGroup(get(rebased, 'back'));
    expect(get(detached, 'back').sheet.group).toBeUndefined();
    expect(get(detached, 'back').rings.get('XXL')!.outline[2].x).toBe(144);
    expect(() => detachSizeGroup(read(detached))).toThrow(/fixed/);
  });
  it('keeps constant rows tied to the actual cut, including after shape changes and gap filling', () => {
    const grouped = assigned();
    const updated = {
      ...grouped,
      pieces: grouped.pieces.map((p) =>
        p.id === 'pocket' ? { ...p, outline: p.outline.map((v) => ({ ...v, x: v.x + 3 })) } : p,
      ),
    };
    expect(get(updated, 'pocket').rings.get('XL')!.outline[0].x).toBe(27);
    const sizes = [...order, 'XXL'];
    const gap = changeSizeGroup(read(updated), { action: 'order', method: 'gap', sizes });
    for (const id of ['p', 'back', 'pocket']) expect(get(gap, id).rings.has('XXL')).toBe(false);
    const filled = changeSizeGroup(read(gap), {
      action: 'order',
      method: 'copy',
      sizes,
      fill: 'XXL',
    });
    for (const id of ['p', 'back', 'pocket']) expect(get(filled, id).rings.has('XXL')).toBe(true);
    const detached = detachSizeGroup(get(filled, 'pocket'));
    expect(get(detached, 'pocket').sheet.sizes).toEqual(['M']);
  });
  it('round-trips an assigned group, step breaks and multi-point edits through the project archive', async () => {
    const state = changeSizeGroup(read(assigned()), { action: 'break', size: 'XL' });
    const edited = commitGradeEdit(
      state,
      previewBatch(read(state), {
        points: ['A', 'B'],
        mode: 'step',
        unit: 'mm',
        operation: 'paste',
        cells: [{ size: 'L', axis: 'x' }],
        text: '4,25\t3\n5\t0',
      }),
    );
    const archive = await roundtrip(edited);
    const after = archive.editable.geometry;
    expect(archive.project.gradeSizes).toEqual(order);
    for (const id of ['p', 'back', 'pocket']) {
      const { sheet, stale } = get(after, id);
      expect(sheet.group).toBe('Shell');
      expect(sheet.breaksBefore).toEqual(['XL']);
      expect(stale.size).toBe(0);
    }
    for (const id of ['A', 'B'])
      expect(pointValues(read(after), id).get('XL')).toEqual({ x: 9.25, y: 3 });
    expect(get(after, 'pocket').rings.get('XL')!.outline).toEqual(
      get(after, 'pocket').rings.get('M')!.outline,
    );
  });
  it('rejects conflicts on another member without a partial edit', () => {
    const grouped = assigned();
    const contrary = {
      ...grouped,
      pieces: grouped.pieces.map((p) =>
        p.id === 'pocket' ? { ...p, grades: { XL: outline } } : p,
      ),
    };
    expect(() =>
      syncSymmetryContours(current(grouped), current(contrary), contrary, [], grouped),
    ).toThrow(/fixed/);
    const stray = {
      ...grouped,
      pieces: grouped.pieces.map((p) =>
        p.id === 'p' ? { ...p, grades: { ...p.grades, OTHER: outline } } : p,
      ),
    };
    expect(() =>
      syncSymmetryContours(current(grouped), current(stray), stray, [], grouped),
    ).toThrow(/group/);
    const protectedState = saveGradeSheet(grouped, {
      ...get(grouped, 'back').sheet,
      locked: ['L'],
    });
    expect(() => changeSizeGroup(read(protectedState), { action: 'remove', size: 'L' })).toThrow(
      /Locked/,
    );
    expect(read(protectedState).rings.has('L')).toBe(true);
    const initial = multi();
    const other = addGradeCopies(initial, get(initial, 'back'), ['M', 'XXL']);
    expect(() => assignSizeGroup(read(other), 'One', new Map([['back', 'fixed']]))).toThrow(
      /ungraded/,
    );
    expect(() => assignSizeGroup(read(other), 'One', new Map([['back', 'graded']]))).toThrow(
      /hide/,
    );
  });
});

describe('grading marks along the cut', () => {
  function withDart(edge: boolean) {
    const model = read(created());
    const piece = model.fixture.pieces.find((p) => p.pieceId === 'p')!;
    const { vertices } = piece.contours[0];
    const point = (x: number, y: number) => toPieceFraction(piece, { x, y });
    const common = { id: 'd1', pieceId: 'p', widthMm: 16 };
    const dart: ShirtDart = edge
      ? {
          ...common,
          kind: 'edge',
          style: 'take-in',
          startId: vertices[0].vertexId,
          endId: vertices[2].vertexId,
          mouth: 0.5,
          tip: point(60, 55),
        }
      : { ...common, kind: 'fish-eye', top: point(60, 80), bottom: point(60, 20), widest: 0.5 };
    const drawn = applyShirtDarts(model.fixture, [dart], true);
    const art = gradeArtwork(drawn, 'p', 'M');
    const settings = dartDefaults(drawn.authoredDarts![0]);
    return { model, scene: gradeScene(model), art, settings };
  }
  it('finds a unique dart owner for each drill and leaves unrelated or ambiguous drills alone', () => {
    for (const edge of [true, false]) {
      const { art } = withDart(edge);
      const origin = art.get('M')!;
      expect(origin.features!.drills.length).toBe(edge ? 1 : 3);
      origin.features!.drills.forEach((_, i) => expect(drillDart(origin, i)).toBe(0));
      expect(
        drillDart({ ...origin, darts: [...origin.darts!, ...origin.darts!] }, 0),
      ).toBeUndefined();
    }
    expect(drillDart(m, 0)).toBeUndefined();
  });
  it('keeps both fixed mouth legs on their stations and recalculates the chord after a grade edit', async () => {
    const piece = {
      ...start.pieces[0],
      outline: [outline[0], { x: 50, y: 0 }, { x: 70, y: 0 }, ...outline.slice(2)],
    };
    const source = { ...start, pieces: [piece] };
    let state = addGradeCopies(source, read(source), order);
    for (const [i, id] of ['A', 'B', 'C', 'D'].entries())
      state = saveGradeSheet(state, bindGradePoint(read(state), 'M', i, id));
    const model = read(state);
    const front = model.fixture.pieces.find((p) => p.pieceId === 'p')!;
    const [, a, b] = front.contours[0].vertices;
    const drawn = applyShirtDarts(
      model.fixture,
      [
        {
          id: 'p-dart',
          pieceId: 'p',
          kind: 'edge',
          style: 'take-in',
          fixedMouth: true,
          mouth: 0.5,
          widthMm: 16,
          startId: a.vertexId,
          endId: b.vertexId,
          tip: toPieceFraction(front, { x: 60, y: 55 }),
        },
      ],
      true,
    );
    const artwork = gradeArtwork(drawn, 'p', 'M');
    const settings = dartDefaults(drawn.authoredDarts![0]);
    const path = {
      mode: 'path',
      start: 'B',
      end: 'C',
      clockwise: false,
      measure: 'fraction',
      value: 0.5,
    } as const;
    const place = (p: Omit<typeof path, 'start'> & { start: string }) =>
      markPreview(model, gradeScene(model), artwork, internal, p, undefined, undefined, settings);
    expect(() => place({ ...path, start: 'A' })).toThrow(/fixed mouth/);
    const result = place(path);
    expect(result.position?.dart?.projected.dart.widthMm).toBe(20);
    const loaded = read((await roundtrip(result.state)).editable.geometry);
    const modified = read(
      commitGradeEdit(loaded.workspace, previewGradeEdit(loaded, 'C', change(5))),
    );
    const view = markOverlay(gradeScene(modified), artwork);
    const dart = view.review.get(modified.sheet.marks![0])?.dart;
    expect(dart?.projected.dart.widthMm).toBeCloseTo(25);
    expect(dart?.pts[1].x).toBeCloseTo(62.5);
    expect(dart?.closed?.length).toBeGreaterThan(4);
  });
  it('walks an edge dart along an actual graded cut and previews closure without replacing the open cut', async () => {
    const { model, scene, art, settings } = withDart(true);
    const place = {
      mode: 'path',
      start: 'A',
      end: 'B',
      clockwise: false,
      measure: 'fraction',
      value: 0.5,
    } as const;
    const grade = { ...settings, width: 20, length: 60 };
    const next = markPreview(model, scene, art, internal, place, undefined, undefined, grade);
    expect(next.position?.dart?.closed?.length).toBeGreaterThan(5);
    const pts = next.artwork.get('L')!.features!.internal[0].pts;
    expect(pts[0].x).toBeCloseTo(50);
    expect(pts[2].x).toBeCloseTo(70);
    expect(pts[1].y).toBeCloseTo(60);
    const reversed = markPreview(
      model,
      scene,
      art,
      internal,
      { ...place, start: 'B', end: 'A', clockwise: true },
      undefined,
      undefined,
      grade,
    );
    expect(reversed.position?.dart?.closed).not.toEqual(next.position?.dart?.closed);
    expect(reversed.position?.dart?.pts[1].x).toBeCloseTo(60);
    expect(reversed.position?.dart?.pts[1].y).toBeCloseTo(60);
    expect(next.artwork.get('L')!.features!.drills[0].at.y).toBeCloseTo(57);
    expect(() =>
      markPreview(
        model,
        scene,
        art,
        { ...internal, kind: 'drills' },
        { mode: 'xy', offset: { x: 1, y: 0 } },
      ),
    ).toThrow(/dart/);
    expect(() =>
      markPreview(
        model,
        scene,
        art,
        internal,
        { ...place, value: 0.01 },
        undefined,
        undefined,
        grade,
      ),
    ).toThrow(/room/);
    const loaded = read((await roundtrip(next.state)).editable.geometry);
    expect(loaded.rings.get('L')!.outline).toEqual(outline);
    const shift = previewGradeEdit(loaded, 'B', change(10));
    const moved = markOverlay(gradeScene(loaded, undefined, shift), art);
    expect(moved.artwork.get('L')!.features!.internal[0].pts[1].x).toBeCloseTo(65);
  });
  it('recomputes the waist, three drills and clearance of a fish-eye dart', () => {
    const { model, scene, art, settings } = withDart(false);
    const project = (x: number) =>
      markPreview(
        model,
        scene,
        art,
        internal,
        { mode: 'xy', offset: { x, y: 0 } },
        undefined,
        undefined,
        { ...settings, length: 50, width: 12, widest: 0.4 },
      );
    const target = project(5).artwork.get('L')!;
    expect(target.darts![0].lengthMm).toBeCloseTo(50);
    const [rim] = internalRulers(target, unstacked);
    expect(rim.name).toBe('Double-ended dart perimeter');
    expect(rim.path.total).toBeGreaterThan(100);
    expect(target.features!.drills.map((p) => Math.round(p.at.y))).toEqual([75, 55, 25]);
    expect(target.features!.internal[0].closed).toBe(true);
    expect(() => project(50)).toThrow(/10 mm/);
  });
  const origin = { origin: 'operator' as const, confidence: 1, ranges: [] };
  const m: GradeArtwork = {
    features: {
      pieceLabel: 'p',
      materialLabel: null,
      quantity: 1,
      grain: null,
      fold: null,
      internal: [],
      notches: [
        {
          ...origin,
          kind: 'notch',
          at: { x: 10, y: 0 },
          seg: [
            { x: 10, y: 0 },
            { x: 10, y: 4 },
          ],
          depthMm: 4,
        },
      ],
      drills: [{ ...origin, kind: 'drill', at: { x: 30, y: 20 }, form: 'circle', sizeMm: 8 }],
    },
  };
  const art = new Map([['M', m]]);
  const notch = { size: 'L', kind: 'notches', index: 0 } as const;
  const internal = { ...notch, kind: 'internal' } as const;
  it.each(['single-turn-hem', 'cut-on-facing'] as const)(
    'uses the verified target sewing edge for a %s and rejects broken turns',
    async (variant) => {
      const outline = start.pieces[0].outline.filter((_, i) => i !== 1);
      const rectangle = { ...start, pieces: [{ ...start.pieces[0], outline }] };
      let workspace = addGradeCopies(rectangle, read(rectangle), order);
      for (const [index, id] of ['A', 'B', 'C'].entries())
        workspace = saveGradeSheet(workspace, bindGradePoint(read(workspace), 'M', index, id));
      const model = read(workspace),
        scene = gradeScene(model);
      const sewing = [
        { x: 10, y: 10 },
        { x: 110, y: 10 },
        { x: 110, y: 90 },
        { x: 10, y: 90 },
      ];
      const seam = [
        { x: 8, y: 15 },
        { x: 112, y: 15 },
        { x: 112, y: 90 },
        { x: 8, y: 90 },
      ];
      const source: GradeArtwork = {
        sewing,
        features: {
          ...m.features!,
          internal: [
            {
              ...origin,
              kind: 'internal',
              closed: false,
              label: 'draft-cad:pattern-line',
              pts: [sewing[0], { x: 60, y: 10 }, sewing[1]],
              authoredTurnAllowance: {
                variant,
                cut: [outline[0], outline[1]],
                sewing: [sewing[0], sewing[1]],
              },
            },
          ],
        },
      };
      const input = new Map<string, GradeArtwork>([
        ['M', source],
        ['L', { sewing: seam }],
      ]);
      const placement = {
        mode: 'path',
        start: 'A',
        end: 'B',
        measure: 'fraction',
        value: 0.5,
        clockwise: false,
      } as const;
      const next = markPreview(model, scene, input, internal, placement);
      const result = next.artwork.get('L')!.features!.internal[0];
      expect(result.pts).toEqual([seam[0], { x: 60, y: 15 }, seam[1]]);
      expect(result.authoredTurnAllowance).toEqual({
        variant,
        cut: [outline[0], outline[1]],
        sewing: [seam[0], seam[1]],
      });
      const loaded = read((await roundtrip(next.state)).editable.geometry);
      expect(
        markOverlay(gradeScene(loaded), input).artwork.get('L')!.features!.internal[0],
      ).toEqual(result);
      const owner = { ...loaded.fixture, gradeArtwork: new Map([['p', input]]) };
      const linked = readPieceGrading(owner, loaded.workspace, 'p');
      expect(() =>
        commitGradeEdit(linked.workspace, previewGradeEdit(linked, 'B', change(10))),
      ).toThrow(/direction/);
      expect(markOverlay(gradeScene(linked), input).errors.size).toBe(0);
      expect(() => markPreview(model, scene, input, internal, { ...placement, end: 'C' })).toThrow(
        /straight cut/,
      );
      expect(() =>
        markPreview(model, scene, new Map([['M', source]]), internal, placement),
      ).toThrow(/sewing/);
      const tilted = seam.map((q, i) => (i === 1 ? { ...q, y: 16 } : q));
      input.set('L', { sewing: tilted });
      expect(() => markPreview(model, scene, input, internal, placement)).toThrow(/direction/);
    },
  );
  function pleatArt(style: string, xs: number[]) {
    return new Map<string, GradeArtwork>([
      [
        'M',
        {
          features: {
            ...m.features!,
            internal: xs.map((x) => ({
              ...origin,
              kind: 'internal',
              label: 'pleat:' + style,
              closed: false,
              pts: [
                { x, y: 90 },
                { x, y: 10 },
              ],
            })),
          },
        },
      ],
    ]);
  }
  const shiftPleat = { mode: 'xy', offset: { x: 10, y: 0 } } as const;
  const wider = { span: 30, angle: 0, extend: true };
  it.each(['knife-right', 'knife-left', 'box', 'inverted'])(
    'moves and folds the entire %s pleat, including its return, through project reload',
    async (style) => {
      const model = read(created());
      const xs = style.startsWith('knife') ? [40, 50, 60] : [40, 45, 50, 55, 60];
      const source = pleatArt(style, xs);
      const next = markPreview(
        model,
        gradeScene(model),
        source,
        internal,
        shiftPleat,
        undefined,
        undefined,
        undefined,
        wider,
      );
      const pleat = next.position!.pleat!;
      expect(pleat.folds).toHaveLength(xs.length - 1);
      expect(pleat.closed.length).toBeGreaterThan(outline.length);
      expect(
        pleat.paths.map((path) => path.map((p) => [+p.x.toFixed(2), +p.y.toFixed(2)])),
      ).toEqual(xs.map((x) => [100, 0].map((y) => [60 + 1.5 * (x - 50), y])));
      const loaded = read((await roundtrip(next.state)).editable.geometry);
      expect(
        markOverlay(gradeScene(loaded), source)
          .artwork.get('L')!
          .features!.internal.map((m) => m.pts),
      ).toEqual(pleat.paths);
      expect(loaded.rings.get('L')!.outline).toEqual(outline);
      const changed = pleatArt(style, [...xs.slice(0, -1), 61]);
      expect(markOverlay(gradeScene(loaded), changed).errors.size).toBe(1);
    },
  );
  it('refuses incomplete, unordered, off-panel or partially matched pleats', () => {
    const model = read(created());
    const project = (xs: number[], index = 0, replace?: number) =>
      markPreview(
        model,
        gradeScene(model),
        new Map([...pleatArt('knife-left', xs), ['L', m] as const]),
        { ...internal, index },
        shiftPleat,
        replace,
        undefined,
        undefined,
        wider,
      );
    expect(() => project([40, 50])).toThrow(/complete/);
    expect(() => project([40, 50, 60], 1)).toThrow(/complete/);
    expect(() => project([40, 60, 50])).toThrow(/order/);
    expect(() => project([95, 105, 115])).toThrow(/cross/);
    expect(() => project([40, 50, 60], 0, 0)).toThrow();
  });
  const pocket = [
    { x: 30, y: 20 },
    { x: 70, y: 20 },
    { x: 70, y: 50 },
    { x: 30, y: 50 },
  ];
  const pocketArt = new Map<string, GradeArtwork>([
    [
      'M',
      {
        features: {
          ...m.features!,
          internal: [{ ...origin, kind: 'internal', closed: true, pts: pocket, label: 'Pocket' }],
        },
      },
    ],
  ]);
  const drill = { ...notch, kind: 'drills' } as const;
  it('walks either way from the exact picked point on the closing pocket edge without altering it', () => {
    const art = pocketArt.get('M')!;
    const source = JSON.stringify(art);
    const [line] = internalRulers(art, unstacked);
    const hit = pickInternal([line], { x: 29.9, y: 35 })!;
    expect(line.path.total).toBe(140);
    expect(hit.start).toBeCloseTo(125);
    const clockwise = internalRoute(line, 'before', hit.start);
    const opposite = internalRoute(line, 'after', hit.start);
    expect(clockwise[0]).toEqual({ x: 30, y: 35 });
    expect(alongRun(clockwise, 25).at).toEqual({ x: 40, y: 50 });
    expect(alongRun(opposite, 25).at).toEqual({ x: 40, y: 20 });
    expect(alongRun(opposite, 140).at).toEqual(clockwise[0]);
    expect(() => alongRun(opposite, 141)).toThrow(/ends at/);
    expect(JSON.stringify(art)).toBe(source);
  });
  it('orients an open line with the displayed frame, ignoring hardware and degenerate marks', () => {
    const mark = pocketArt.get('M')!.features!.internal[0];
    const path = {
      ...mark,
      closed: false,
      pts: [
        { x: 90, y: 30 },
        { x: 70, y: 20 },
        { x: 40, y: 30 },
      ],
    };
    const ignored = { ...path };
    const art = {
      features: {
        ...m.features!,
        internal: [ignored, { ...path, pts: [path.pts[0], path.pts[0]] }, path, { ...path }],
      },
      fastenerMarks: new Set([ignored]),
    };
    const lines = internalRulers(art, unstacked);
    expect(lines.map((l) => l.index)).toEqual([2, 3]);
    expect(lines[0].name).not.toEqual(lines[1].name);
    expect(pickInternal(lines, { x: 70, y: 20 }, 3)?.index).toBe(3);
    expect(internalRoute(lines[0], 'before')[0]).toEqual({ x: 40, y: 30 });
    const rotated = internalRulers(art, { ...unstacked, cos: 0, sin: 1 })[0];
    expect(rotated.sides).toEqual(['From top', 'From bottom']);
    expect(internalRoute(rotated, 'before')[0]).toEqual({ x: 90, y: 30 });
    expect(path.pts[0].x).toBe(90);
  });
  const fromSewing = (defaultMm: number) => ({
    master: 'sewing' as const,
    profile: { defaultMm, edges: [], corners: [] },
  });
  it('keeps the pocket and drill fixed while their anchor corners move, including after ZIP', async () => {
    const source = pocketArt.get('M')!;
    const a = read(created());
    const b = read(
      markPreview(a, gradeScene(a), pocketArt, internal, {
        mode: 'point',
        start: 'B',
        offset: { x: -60, y: 40 },
      }).state,
    );
    const marked = markPreview(b, gradeScene(b), pocketArt, drill, {
      mode: 'point',
      start: 'A',
      offset: { x: 30, y: 20 },
    });
    const model = read(marked.state);
    const first = previewAllowance(model, 'L', { master: 'cut', mm: 10 }, source);
    expect(first.allowancePreview).toMatchObject({ internal: 1, drills: 1, moved: 0 });
    const base = read(commitGradeEdit(model.workspace, first));
    const verify = (layer: typeof a) => {
      const result = markOverlay(
        gradeScene(layer),
        new Map([...pocketArt, ['L', layer.fixture.gradeArtwork!.get('p')!.get('L')!] as const]),
      );
      expect(result.errors.size).toBe(0);
      const features = result.artwork.get('L')!.features!;
      expect(features.internal).toEqual(marked.artwork.get('L')!.features!.internal);
      expect(features.drills).toEqual(marked.artwork.get('L')!.features!.drills);
      expect(layer.rings.get('S')!.outline).toEqual(a.rings.get('S')!.outline);
    };
    verify(base);
    const changed = previewAllowance(base, 'L', fromSewing(15), source);
    const saved = read(
      (await roundtrip(commitGradeEdit(base.workspace, changed))).editable.geometry,
    );
    verify(saved);
    expect(saved.sheet.marks?.map((m) => m.placement)).toEqual([
      { mode: 'point', start: 'B', offset: { x: -65, y: 45 } },
      { mode: 'point', start: 'A', offset: { x: 35, y: 25 } },
    ]);
    const restored = read(
      commitGradeEdit(saved.workspace, previewAllowance(saved, 'L', fromSewing(10), source)),
    );
    verify(restored);
    expect(restored.sheet.marks).toEqual(model.sheet.marks);
    expect(base.sheet.marks).toEqual(model.sheet.marks);
    const stale = {
      features: { ...source.features!, drills: [{ ...source.features!.drills[0], sizeMm: 3 }] },
    };
    expect(() => previewAllowance(base, 'L', fromSewing(15), stale)).toThrow(/changed/);
  });
  it.each([false, true])(
    're-reads the pocket, its closure and the drill after an allowance edit, ZIP and graded DXF (cut-bound %s)',
    async (bound) => {
      const initial = created();
      const a = read({
        ...initial,
        pieces: initial.pieces.map((piece) => ({
          ...piece,
          features: pocketArt.get('M')!.features,
        })),
      });
      const marks = gradeArtwork(a.fixture, 'p', 'M');
      const b = read(
        markPreview(
          a,
          gradeScene(a),
          marks,
          internal,
          bound
            ? { ...p, measure: 'start', value: 30 }
            : {
                mode: 'point',
                start: 'B',
                offset: { x: -60, y: 40 },
              },
          undefined,
          bound ? { ...rigidLine, pivot: 'first' } : undefined,
        ).state,
      );
      const c = read(
        markPreview(
          b,
          gradeScene(b),
          marks,
          drill,
          bound
            ? { ...p, measure: 'end', value: 30 }
            : {
                mode: 'point',
                start: 'A',
                offset: { x: 20, y: 25 },
              },
        ).state,
      );
      const d = read(
        commitGradeEdit(
          c.workspace,
          previewAllowance(c, 'L', { master: 'cut', mm: 10 }, marks.get('M')),
        ),
      );
      const edit = previewAllowance(d, 'L', fromSewing(15), marks.get('M'));
      const saved = (await roundtrip(commitGradeEdit(d.workspace, edit))).editable.geometry;
      const file = makeShirtGradedDxf(current(saved), draft.source, order, saved)!;
      const report = await checkGradedCuts(file);
      expect(
        report.checks.filter((row) => row.state === 'required').map((row) => row.label),
      ).toEqual([]);
      const larger = report.outlines!.find((row) => row.size === 'L' && row.piece === 'p')!;
      const restored = larger.artwork!.features!;
      const { dx, dy } = file.offsets.p;
      expect(larger.sewing?.distance?.within).toBe(true);
      expect(restored.internal).toHaveLength(1);
      expect(restored.internal[0].closed).toBe(true);
      const { width, height, center } = lineBounds(restored.internal[0].pts);
      expect(width).toBeCloseTo(40, 3);
      expect(height).toBeCloseTo(30, 3);
      expect(center.x - dx).toBeCloseTo(bound ? 45 : 60, 3);
      expect(center.y - dy).toBeCloseTo(bound ? 10 : 40, 3);
      expect(restored.drills).toHaveLength(1);
      expect(restored.drills[0].form).toBe('circle');
      expect(restored.drills[0].sizeMm).toBeCloseTo(8, 3);
      expect(restored.drills[0].at.x - dx).toBeCloseTo(bound ? 125 : 20, 3);
      expect(restored.drills[0].at.y - dy).toBeCloseTo(bound ? 75 : 25, 3);
    },
  );
  it.each([
    ['start', 30, false, { x: 30, y: 0 }, { x: 25, y: -5 }],
    ['end', 30, false, { x: 120, y: 70 }, { x: 125, y: 75 }],
    ['fraction', 0.25, false, { x: 55, y: 0 }, { x: 55, y: -5 }],
    ['start', 30, true, { x: 0, y: 30 }, { x: -5, y: 25 }],
  ] as const)(
    'keeps %s cut placement at %s, clockwise %s, through preview, ZIP and reversal',
    async (measure, value, clockwise, old, at) => {
      const a = read(created());
      const rule = { ...p, measure, value, clockwise };
      const b = read(markPreview(a, gradeScene(a), pocketArt, drill, rule).state);
      const source = pocketArt.get('M')!;
      const seam = previewAllowance(b, 'L', { master: 'cut', mm: 10 }, source);
      expect(seam.allowancePreview?.shifted).toEqual([]);
      const c = read(commitGradeEdit(b.workspace, seam));
      const change = previewAllowance(c, 'L', fromSewing(15), source);
      expect(change.allowancePreview?.shifted).toMatchObject([{ kind: 'drills', at: old }]);
      expect(c.sheet.marks?.[0].placement).toEqual(rule);
      const location = (model: typeof a) =>
        markOverlay(gradeScene(model), pocketArt).artwork.get('L')!.features!.drills[0].at;
      expect(location(c)).toEqual(old);
      const expected = { x: expect.closeTo(at.x, 8), y: expect.closeTo(at.y, 8) };
      expect(location(change.layer!)).toEqual(expected);
      const saved = read((await roundtrip(commitGradeEdit(c.workspace, change))).editable.geometry);
      expect(saved.sheet.marks?.[0].placement).toEqual(rule);
      expect(location(saved)).toEqual(expected);
      const reset = previewAllowance(saved, 'L', fromSewing(10), source);
      expect(location(reset.layer!)).toEqual(old);
    },
  );
  it.each([
    [
      'start',
      150,
      [
        [-5, -5],
        [80, -5],
        [125, -5],
        [125, 15],
      ],
    ],
    [
      'end',
      150,
      [
        [125, 105],
        [125, -5],
        [85, -5],
      ],
    ],
    [
      'fraction',
      0.75,
      [
        [-5, -5],
        [80, -5],
        [125, -5],
        [125, 45],
      ],
    ],
  ] as const)(
    'shows only the measured part of the cut around the corner for %s',
    (measure, value, points) => {
      const a = read(created());
      const b = read(
        commitGradeEdit(a.workspace, previewAllowance(a, 'L', { master: 'cut', mm: 10 })),
      );
      const c = read(
        markPreview(b, gradeScene(b), pocketArt, drill, { ...p, measure, value }).state,
      );
      const change = previewAllowance(c, 'L', fromSewing(15), pocketArt.get('M'));
      const trace = change.allowancePreview!.shifted[0];
      expect(trace.measured).toEqual(
        points.map(([x, y]) => ({ x: expect.closeTo(x, 8), y: expect.closeTo(y, 8) })),
      );
      expect(trace.measured.at(-1)).toEqual(trace.after);
    },
  );
  it('moves the entire path-bound pocket from its first point, without clipping its other edges', () => {
    const a = read(created());
    const b = read(
      commitGradeEdit(a.workspace, previewAllowance(a, 'L', { master: 'cut', mm: 10 })),
    );
    const shape = { ...rigidLine, pivot: 'first' as const };
    const place = (value: number) =>
      read(
        markPreview(
          b,
          gradeScene(b),
          pocketArt,
          internal,
          { ...p, measure: 'start', value },
          undefined,
          shape,
        ).state,
      );
    const original = place(30);
    const edit = previewAllowance(original, 'L', fromSewing(15), pocketArt.get('M'));
    expect(edit.allowancePreview?.shifted).toMatchObject([
      {
        kind: 'internal',
        line: { closed: true, points: pocket.map(({ x, y }) => ({ x, y: y - 20 })) },
      },
    ]);
    const updated = markOverlay(gradeScene(edit.layer!), pocketArt);
    expect(updated.artwork.get('L')!.features!.internal[0].pts).toEqual(
      pocket.map(({ x, y }) => ({ x: expect.closeTo(x - 5, 8), y: expect.closeTo(y - 25, 8) })),
    );
    expect(() => previewAllowance(place(79), 'L', fromSewing(5), pocketArt.get('M'))).toThrow(
      /crosses/,
    );
  });
  it('rejects a shortened cut if it would strand a drill beyond its end point', () => {
    const a = read(created());
    const b = read(
      commitGradeEdit(a.workspace, previewAllowance(a, 'L', { master: 'cut', mm: 10 })),
    );
    const c = read(
      markPreview(b, gradeScene(b), pocketArt, drill, { ...p, measure: 'end', value: 210 }).state,
    );
    expect(() => previewAllowance(c, 'L', fromSewing(5), pocketArt.get('M'))).toThrow(
      /outside the 200\.00 mm cut/,
    );
  });
  it('moves a cut notch without moving the pocket or the drill on the same piece', () => {
    const features = pocketArt.get('M')!.features!;
    const source = {
      features: {
        ...features,
        notches: [{ ...features.notches[0], seamSourceAt: { x: 10, y: 10 } }],
      },
    };
    const a = read(created());
    const b = read(
      commitGradeEdit(a.workspace, previewAllowance(a, 'L', { master: 'cut', mm: 10 })),
    );
    const inputs = (model: typeof a) =>
      new Map<string, GradeArtwork>([
        ['M', source],
        ['L', model.fixture.gradeArtwork!.get('p')!.get('L')!],
      ]);
    const c = read(
      markPreview(b, gradeScene(b), inputs(b), notch, { ...p, measure: 'end', value: 30 }).state,
    );
    const d = read(
      markPreview(c, gradeScene(c), inputs(c), internal, { mode: 'xy', offset: { x: 10, y: 0 } })
        .state,
    );
    const e = read(
      markPreview(d, gradeScene(d), inputs(d), drill, {
        mode: 'point',
        start: 'A',
        offset: { x: 20, y: 25 },
      }).state,
    );
    const preview = previewAllowance(e, 'L', fromSewing(15), source);
    expect(preview.allowancePreview).toMatchObject({ moved: 1, drills: 1, internal: 1 });
    const result = read(commitGradeEdit(e.workspace, preview));
    const overlay = markOverlay(gradeScene(result), inputs(result));
    expect(overlay.errors.size).toBe(0);
    const updated = overlay.artwork.get('L')!.features!;
    expect(updated.notches[0]).toMatchObject({
      at: { x: 125, y: 70 },
      seamSourceAt: { x: 110, y: 70 },
    });
    expect(updated.drills[0].at).toEqual({ x: 20, y: 25 });
    expect(updated.internal[0].pts).toEqual(pocket.map(({ x, y }) => ({ x: x + 10, y })));
    expect(() => previewAllowance(e, 'L', { master: 'cut', mm: 11 }, source)).toThrow(
      /graded marks/,
    );
  });
  it('keeps the XY pivot, angle and scale when the cut expands', () => {
    const model = read(created());
    const marked = markPreview(
      model,
      gradeScene(model),
      pocketArt,
      internal,
      { mode: 'xy', offset: { x: 10, y: 15 } },
      undefined,
      { ...rigidLine, x: 1.2, angle: 30 },
    );
    const a = read(marked.state);
    const source = pocketArt.get('M')!;
    const b = read(
      commitGradeEdit(a.workspace, previewAllowance(a, 'L', { master: 'cut', mm: 10 }, source)),
    );
    const c = read(commitGradeEdit(b.workspace, previewAllowance(b, 'L', fromSewing(15), source)));
    expect(c.sheet.marks).toEqual(a.sheet.marks);
    expect(markOverlay(gradeScene(c), pocketArt).artwork.get('L')!.features!.internal).toEqual(
      marked.artwork.get('L')!.features!.internal,
    );
  });
  it.each([drill, internal])(
    'rejects a cut through $kind without changing the saved rule',
    (selection) => {
      const a = read(created());
      const b = read(
        commitGradeEdit(a.workspace, previewAllowance(a, 'L', { master: 'cut', mm: 10 })),
      );
      const marked = markPreview(b, gradeScene(b), pocketArt, selection, {
        mode: 'xy',
        offset: { x: -27, y: 10 },
      });
      const model = read(marked.state);
      const snapshot = JSON.stringify(model.workspace);
      expect(() => previewAllowance(model, 'L', fromSewing(5), pocketArt.get('M'))).toThrow(
        /outside the cut|crosses/,
      );
      expect(JSON.stringify(model.workspace)).toBe(snapshot);
    },
  );
  it('moves a pocket from a named point, keeping its footprint and arc lengths across preview, ZIP and undo', async () => {
    const model = read(created());
    const next = markPreview(model, gradeScene(model), pocketArt, internal, {
      mode: 'point',
      start: 'B',
      offset: { x: -60, y: 40 },
    });
    const get = (art: ReadonlyMap<string, GradeArtwork>) => art.get('L')!.features!.internal[0];
    expect(lineBounds(get(next.artwork).pts)).toEqual({
      width: 40,
      height: 30,
      center: { x: 60, y: 40 },
    });
    expect(get(next.artwork).label).toBe('Pocket');
    const restored = read((await roundtrip(next.state)).editable.geometry);
    const edit = previewGradeEdit(restored, 'B', change(5));
    const moved = markOverlay(gradeScene(restored, undefined, edit), pocketArt);
    const originalPocket = internalRulers(next.artwork.get('L'), unstacked)[0];
    const gradedPocket = internalRulers(moved.artwork.get('L'), unstacked)[0];
    expect(gradedPocket.path.total).toBe(originalPocket.path.total);
    const a = alongRun(internalRoute(originalPocket, 'after'), 60).at;
    expect(alongRun(internalRoute(gradedPocket, 'after'), 60).at).toEqual({ ...a, x: a.x + 5 });
    expect(get(moved.artwork).pts).toEqual(pocket.map((p) => ({ x: p.x + 15, y: p.y + 5 })));
    expect(
      lineBounds(get(markOverlay(gradeScene(restored), pocketArt).artwork).pts).center,
    ).toEqual({ x: 60, y: 40 });
    expect(model.sheet.marks).toBeUndefined();
    expect(() =>
      markPreview(model, gradeScene(model), pocketArt, internal, {
        mode: 'xy',
        offset: { x: 55, y: 0 },
      }),
    ).toThrow(/crosses/);
  });
  it('rotates a scaled line around its first point, preserving quadratic controls and detecting source edits', () => {
    const model = read(created());
    const shape = { ...rigidLine, x: 1.5, pivot: 'first' as const, angle: 90 };
    const placement = { mode: 'xy' as const, offset: { x: 10, y: 0 } };
    const next = markPreview(
      model,
      gradeScene(model),
      pocketArt,
      internal,
      placement,
      undefined,
      shape,
    );
    const projected = next.artwork.get('L')!.features!.internal[0];
    expect(projected.pts[0]).toEqual({ x: 40, y: 20 });
    expect(lineBounds(projected.pts).width).toBeCloseTo(30);
    expect(lineBounds(projected.pts).height).toBeCloseTo(60);
    const points = pocket.slice(0, 2);
    const curve = moveInternal(
      { points, closed: false, quadratic: [points[0], { x: 50, y: 28 }, points[1]] },
      { x: 40, y: 20 },
      outline,
      shape,
    );
    expect(curve.authoredQuadratic?.[1].x).toBeCloseTo(32);
    expect(curve.authoredQuadratic?.[1].y).toBeCloseTo(50);
    const altered = new Map<string, GradeArtwork>([
      [
        'M',
        {
          features: {
            ...m.features!,
            internal: [
              {
                ...origin,
                kind: 'internal',
                closed: true,
                pts: [pocket[1], pocket[0], ...pocket.slice(2)],
                label: 'Pocket',
              },
            ],
          },
        },
      ],
    ]);
    expect(markOverlay(gradeScene(read(next.state)), altered).errors.size).toBe(1);
  });
  it('detects an excursion into a very narrow concavity and permits overlap with a straight boundary', () => {
    const ring = [
      [0, 0],
      [100, 0],
      [100, 100],
      [50.01, 100],
      [50.01, 50],
      [50, 50],
      [50, 100],
      [0, 100],
    ].map(([x, y]) => ({ x, y }));
    const line = {
      points: [
        { x: 10, y: 80 },
        { x: 90, y: 80 },
      ],
      closed: false,
    };
    expect(() => moveInternal(line, { x: 50, y: 80 }, ring)).toThrow(/crosses/);
    expect(moveInternal(line, { x: 50, y: 0 }, ring).pts[1]).toEqual({ x: 90, y: 0 });
  });
  const p = {
    mode: 'path',
    measure: 'fraction',
    value: 0.25,
    clockwise: false,
    start: 'A',
    end: 'C',
  } as const;
  function groupedMark(shape: 'double' | 'triple' | 'v', groupId = 'g'): GradeArtwork {
    const xs = shape === 'triple' ? [17, 20, 23] : [18.5, 21.5];
    return {
      features: {
        ...m.features!,
        notches: xs.map((x, index) => ({
          ...m.features!.notches[0],
          at: { x, y: 0 },
          seg: [
            { x, y: 0 },
            { x: shape === 'v' ? 20 : x, y: 4 },
          ],
          authoredGroup: { index, shape, groupId },
        })),
      },
    };
  }
  it.each(['double', 'triple', 'v'] as const)(
    'round-trips an authored %s through DXF, allowance transfer, project and a second DXF',
    async (shape) => {
      const state = created();
      const base = read({
        ...state,
        pieces: state.pieces.map((piece) => ({
          ...piece,
          features: groupedMark(shape).features,
        })),
      });
      const marked = markPreview(
        base,
        gradeScene(base),
        gradeArtwork(base.fixture, 'p', 'M'),
        notch,
        { ...p, measure: 'end', value: 30 },
      );
      const input = makeShirtGradedDxf(current(marked.state), draft.source, order, marked.state)!;
      const document = { file: new File([input.blob], input.fileName) };
      const imported = await readShirtPatternSource(document, 'M');
      const empty: WorkspacePatternGeometry = { pieces: [], removed: [] };
      const model = readPieceGrading(applyWorkspacePattern(imported.fixture, empty), empty, 'p');
      const strokes = (model: typeof base) =>
        model.fixture.gradeArtwork!.get('p')!.get('L')!.features!.notches;
      const expected = strokes(model);
      expect(expected.map((n) => n.authoredGroup?.shape)).toEqual(
        shape === 'triple' ? [shape, shape, shape] : [shape, shape],
      );
      const before = commitGradeEdit(
        empty,
        previewAllowance(model, 'L', { master: 'cut', mm: 10 }),
      );
      const linked = readPieceGrading(applyWorkspacePattern(imported.fixture, before), before, 'p');
      const move = previewAllowance(linked, 'L', fromSewing(15));
      expect(move.allowancePreview).toMatchObject({ moved: 1, kept: 0 });
      // Reassign the existing notch to 40 mm from the end of the edge.
      // The hidden imported mark must still be recoverable after changing the cut.
      const readImported = (state: WorkspacePatternGeometry) =>
        readPieceGrading(applyWorkspacePattern(imported.fixture, state), state, 'p');
      let bound = before;
      for (const size of ['M', 'L']) {
        const ring = readImported(bound).rings.get(size)!.outline;
        const side = Math.max(...ring.map((q) => q.x));
        const right = ring.filter((q) => q.x === side);
        const ends = [Math.min(...right.map((q) => q.y)), Math.max(...right.map((q) => q.y))];
        for (const [i, y] of ends.entries()) {
          const index = ring.findIndex((q) => q.x === side && q.y === y);
          bound = saveGradeSheet(
            bound,
            bindGradePoint(readImported(bound), size, index, i ? 'top' : 'base'),
          );
        }
      }
      const ready = readImported(bound);
      const artwork = (m: typeof base) => gradeArtwork(m.fixture, 'p', 'M');
      const override = markPreview(
        ready,
        gradeScene(ready),
        artwork(ready),
        notch,
        {
          ...p,
          measure: 'end',
          value: 40,
          start: 'base',
          end: 'top',
        },
        0,
      );
      const active = readImported(override.state);
      const preview = previewAllowance(active, 'L', fromSewing(15), artwork(active).get('M'));
      expect(preview.allowancePreview).toMatchObject({ moved: 1, kept: 0, shifted: [{ shape }] });
      const edited = commitGradeEdit(override.state, preview);
      const working = applyWorkspacePattern(imported.fixture, edited);
      const { blob } = await makeShirtProjectDownload(working, imported.source, {
        placements: working.pieces.map(({ pieceId, positionM, sourceCenterMm }) => ({
          pieceId,
          sourceOriginM: [sourceCenterMm.x * 0.001, sourceCenterMm.y * 0.001, 0] as const,
          translationM: positionM,
          rotationRowMajor: [1, 0, 0, 0, 1, 0, 0, 0, 1] as const,
        })),
        editable: { geometry: edited, edits: {}, seams: [] },
      });
      const zip = await readShirtProjectArchive(new File([blob], 'group.zip'));
      if (!('file' in zip.document)) throw Error('Expected the original DXF.');
      const reopened = await readShirtPatternSource(zip.document, 'M');
      const saved = zip.editable.geometry;
      const result = readPieceGrading(applyWorkspacePattern(reopened.fixture, saved), saved, 'p');
      expect(strokes(result)).toEqual(strokes(move.layer!));
      const overlay = markOverlay(gradeScene(result), artwork(result));
      expect([...overlay.errors.values()]).toEqual([]);
      const visible = overlay.artwork.get('L')!.features!.notches;
      expect(visible.map((n) => n.seamSourceAt)).toEqual(
        override.artwork.get('L')!.features!.notches.map((n) => n.seamSourceAt),
      );
      expect(visible[0].at.y - strokes(result)[0].at.y).toBeCloseTo(-10, 6);
      // Copy the attached rule as well as the original behind it. Removing
      // the override in the new height must not touch the previous height.
      const readCopy = (state: WorkspacePatternGeometry) =>
        readPieceGrading(applyWorkspacePattern(reopened.fixture, state), state, 'p');
      const heights = configureHeights(result, 170, [170, 176, 182]);
      const taller = addHeightCell(readCopy(heights), 'L', 176);
      const copy = readCopy(workspacePatternSchema.parse(JSON.parse(JSON.stringify(taller.state))));
      const copied = markOverlay(gradeScene(copy), artwork(copy));
      expect([...copied.errors.values()]).toEqual([]);
      const locations = (art: GradeArtwork) =>
        art.features!.notches.map(({ at, seg, seamSourceAt, authoredGroup, depthMm }) => ({
          at,
          seg,
          seamSourceAt,
          authoredGroup,
          depthMm,
        }));
      expect(locations(copied.artwork.get(taller.key)!)).toEqual(
        locations(overlay.artwork.get('L')!),
      );
      const released = markPreview(copy, gradeScene(copy), artwork(copy), {
        ...notch,
        size: taller.key,
      });
      expect(locations(released.artwork.get(taller.key)!)).toEqual(
        locations(artwork(result).get('L')!),
      );
      expect(locations(released.artwork.get('L')!)).toEqual(locations(overlay.artwork.get('L')!));
      const bad = structuredClone(taller.state);
      bad
        .grading!.sheets.find((s) => s.pieceId === 'p')!
        .rows.find((r) => r.size === taller.key)!
        .allowance!.notchOrigins!.pop();
      expect(workspacePatternSchema.safeParse(bad).success).toBe(false);
      const removed = markPreview(result, gradeScene(result), artwork(result), notch);
      expect(removed.artwork.get('L')!.features!.notches).toEqual(strokes(result));
      for (const [i, n] of strokes(result).entries()) {
        expect(n.authoredGroup).toEqual(expected[i].authoredGroup);
        expect(n.seamSourceAt).toEqual(strokes(linked)[i].seamSourceAt);
        expect(n.at.x - expected[i].at.x).toBeCloseTo(5, 6);
      }
      const output = makeShirtGradedDxf(result.fixture, reopened.source, order, saved)!;
      const report = await checkGradedCuts(output);
      expect(report.checks.filter((row) => row.state === 'required').map((r) => r.label)).toEqual(
        [],
      );
      const after = report.outlines!.find((row) => row.size === 'L' && row.piece === 'p')!;
      const actual = after.artwork!.features!.notches;
      // The rule moves the mark 10 mm. Extending the allowance at the
      // upper corner adds another 5 mm to the distance measured on the cut.
      const pair = inspectionHints(
        [
          { cut: linked.rings.get('L')!.outline, features: artwork(linked).get('L')!.features },
          { cut: after.cut.file!, features: after.artwork!.features },
        ],
        [[], []],
        '',
      );
      for (const [i, hints] of pair.entries()) {
        const readings = hints.boundaries.filter((line) => line.target);
        expect(readings).toHaveLength(expected.length);
        for (const reading of readings) expect(reading.peer?.mm).toBeCloseTo(i ? 30 : 45, 3);
      }
      expect(actual.map((n) => n.authoredGroup)).toEqual(expected.map((n) => n.authoredGroup));
      for (const [i, n] of actual.entries()) {
        expect(n.at.y - output.offsets.p.dy).toBeCloseTo(visible[i].at.y, 3);
        expect(n.at.x - output.offsets.p.dx).toBeCloseTo(visible[i].at.x, 3);
      }
    },
  );
  it.each(['double', 'triple', 'v'] as const)(
    'transfers all %s strokes about the centre, preserving both identity and direction',
    async (shape) => {
      const model = read(created()),
        scene = gradeScene(model);
      const source = groupedMark(shape);
      const marks = new Map([
        ['M', source],
        ['L', groupedMark(shape, 'target')],
      ]);
      const next = markPreview(model, scene, marks, notch, { ...p, measure: 'end', value: 30 }, 0);
      const ns = next.artwork.get('L')!.features!.notches;
      expect(ns.length).toBe(shape === 'triple' ? 3 : 2);
      for (const [i, n] of ns.entries()) {
        expect(n.authoredGroup).toEqual({ index: i, shape, groupId: 'target' });
        expect(n.at).toEqual({ x: 120, y: 50 + source.features!.notches[i].at.x });
        expect(n.seg[1]).toEqual({ x: 116, y: shape === 'v' ? 70 : n.at.y });
      }
      const loaded = read((await roundtrip(next.state)).editable.geometry);
      expect(markOverlay(gradeScene(loaded), marks).artwork.get('L')!.features!.notches).toEqual(
        ns,
      );
      expect(() =>
        markPreview(model, scene, marks, notch, { ...p, measure: 'start', value: 119 }, 0),
      ).toThrow(/same cut/);
      expect(() => markPreview(model, scene, marks, { ...notch, index: 1 }, p)).toThrow(/complete/);
      expect(() =>
        markPreview(
          model,
          scene,
          new Map([
            ['M', source],
            ['L', m],
          ]),
          notch,
          p,
          0,
        ),
      ).toThrow(/shape/);
      const changed = groupedMark(shape);
      changed.features!.notches[1].seg[1].y = 5;
      expect(
        markOverlay(gradeScene(loaded), new Map([...marks, ['M', changed] as const])).errors.size,
      ).toBe(1);
    },
  );
  it('ties an allowance notch to the actual sewing line, rejecting absent or ambiguous corners', () => {
    const model = read(created()),
      scene = gradeScene(model);
    const source = {
      features: {
        ...m.features!,
        notches: [{ ...m.features!.notches[0], seamSourceAt: { x: 10, y: 10 } }],
      },
    };
    const sewing = [
      { x: 10, y: 10 },
      { x: 110, y: 10 },
      { x: 110, y: 90 },
      { x: 10, y: 90 },
    ];
    const marks = new Map<string, GradeArtwork>([
      ['M', source],
      ['L', { sewing }],
    ]);
    const next = markPreview(model, scene, marks, notch, { ...p, measure: 'end', value: 30 });
    expect(next.artwork.get('L')!.features!.notches[0].seamSourceAt).toEqual({ x: 110, y: 70 });
    expect(() =>
      markPreview(model, scene, marks, notch, { ...p, measure: 'start', value: 3 }),
    ).toThrow(/sewing/);
    expect(() => markPreview(model, scene, new Map([['M', source]]), notch, p)).toThrow(/sewing/);
  });
  it.each(['single', 'double', 'triple', 'v'] as const)(
    'keeps the original %s notch contacts on sewing after a change of width',
    async (shape) => {
      const a = read(created());
      const b = read(
        commitGradeEdit(a.workspace, previewAllowance(a, 'L', { master: 'cut', mm: 10 })),
      );
      const raw = shape === 'single' ? m : groupedMark(shape);
      const source = {
        features: {
          ...raw.features!,
          notches: raw.features!.notches.map((n) => ({ ...n, seamSourceAt: { x: n.at.x, y: 10 } })),
        },
      };
      const inputs = (model: typeof a) =>
        new Map<string, GradeArtwork>([
          ['M', source],
          ['L', model.fixture.gradeArtwork!.get('p')!.get('L')!],
        ]);
      const marked = markPreview(b, gradeScene(b), inputs(b), notch, {
        ...p,
        measure: 'end',
        value: 30,
      });
      const model = read(marked.state);
      const change = {
        master: 'sewing' as const,
        profile: { defaultMm: 15, edges: [], corners: [] },
      };
      expect(() => previewAllowance(model, 'L', change, raw)).toThrow(/changed/);
      const moved = previewAllowance(model, 'L', change, source);
      expect(moved.allowancePreview?.moved).toBe(1);
      expect(moved.allowancePreview?.shifted).toMatchObject([
        {
          kind: 'notches',
          at: { x: 120, y: 70 },
          after: { x: 125, y: 70 },
          strokes: marked.artwork.get('L')!.features!.notches.map((n) => n.seg),
        },
      ]);
      const saved = read((await roundtrip(commitGradeEdit(marked.state, moved))).editable.geometry);
      const result = markOverlay(gradeScene(saved), inputs(saved));
      expect(result.errors.size).toBe(0);
      const strokes = result.artwork.get('L')!.features!.notches;
      expect(strokes.map((n) => n.seamSourceAt)).toEqual(
        marked.artwork.get('L')!.features!.notches.map((n) => n.seamSourceAt),
      );
      expect(strokes.every((n) => n.at.x === 125)).toBe(true);
      expect(saved.sheet.marks![0].placement).toMatchObject({ measure: 'end', value: 35 });
      const unbound = markPreview(b, gradeScene(b), new Map([['M', raw]]), notch, {
        ...p,
        measure: 'end',
        value: 30,
      });
      expect(() => previewAllowance(read(unbound.state), 'L', change, raw)).toThrow(/sewing edge/);
    },
  );
  it.each(['start', 'fraction'] as const)(
    'updates a notch by %s without drifting through a change and its inverse',
    (measure) => {
      const a = read(created());
      const b = read(
        commitGradeEdit(a.workspace, previewAllowance(a, 'L', { master: 'cut', mm: 10 })),
      );
      const source = {
        features: {
          ...m.features!,
          notches: [{ ...m.features!.notches[0], seamSourceAt: { x: 10, y: 10 } }],
        },
      };
      const input = new Map<string, GradeArtwork>([
        ['M', source],
        ['L', b.fixture.gradeArtwork!.get('p')!.get('L')!],
      ]);
      const value = measure === 'start' ? 44 : 44 / 220;
      const marked = markPreview(b, gradeScene(b), input, notch, { ...p, measure, value });
      const original = read(marked.state);
      const resize = (model: typeof a, defaultMm: number) =>
        previewAllowance(
          model,
          'L',
          {
            master: 'sewing',
            profile: { defaultMm, edges: [], corners: [] },
          },
          source,
        ).layer!;
      function verify(layer: typeof a, mm: number, total: number) {
        const placement = layer.sheet.marks![0].placement;
        if (placement.mode !== 'path') throw new Error('Missing notch interval.');
        expect(placement.measure).toBe(measure);
        expect(placement.value).toBeCloseTo(measure === 'start' ? mm : mm / total, 10);
        expect(pathStation(layer.rings.get('L')!, placement).at.x).toBeCloseTo(44, 9);
      }
      let restored = original;
      for (let i = 0; i < 20; i++) {
        const changed = resize(restored, 15);
        verify(changed, 49, 240);
        restored = resize(changed, 10);
        verify(restored, 44, 220);
      }
      expect(() => previewAllowance(original, 'L', { master: 'cut', mm: 11 }, source)).toThrow(
        /graded marks/,
      );
    },
  );
  it('walks a corner, preserves depth and direction, uses the same physical path on reversed rings', () => {
    const model = read(created()),
      scene = gradeScene(model);
    const result = markPreview(model, scene, art, notch, { ...p, measure: 'end', value: 30 });
    const n = result.artwork.get('L')!.features!.notches[0];
    expect(n.at).toEqual({ x: 120, y: 70 });
    expect(n.seg[1]).toEqual({ x: 116, y: 70 });
    const ring = model.rings.get('L')!;
    const reversed = {
      ...ring,
      vertices: [...ring.vertices].reverse(),
      outline: [...ring.outline].reverse(),
    };
    expect(pathStation(reversed, p)).toEqual(pathStation(ring, p));
    expect(pathStation(ring, { ...p, clockwise: true, measure: 'start', value: 20 }).at).toEqual({
      x: 0,
      y: 20,
    });
    expect(() => pathStation(ring, { ...p, measure: 'end', value: 221 })).toThrow(/outside/);
    expect(() =>
      markPreview(model, scene, art, notch, { mode: 'xy', offset: { x: 0, y: 2 } }),
    ).toThrow(/off the cut/);
  });
  it('rejects a point edit that would strand a fixed notch beyond the cut', () => {
    const model = read(created());
    const next = markPreview(model, gradeScene(model), art, notch, {
      ...p,
      end: 'B',
      measure: 'start',
      value: 115,
    });
    const edit = previewGradeEdit(read(next.state), 'B', change(-10));
    expect(() => commitGradeEdit(next.state, edit)).toThrow(/notches 1.*outside/);
  });
  it('keeps the live rule through previews, ZIP, rebase, rename and removal', async () => {
    const model = read(created());
    const a = markPreview(model, gradeScene(model), art, notch, { ...p, end: 'B' });
    const row = read(a.state);
    expect(a.position?.at.x).toBe(30);
    expect(() => releaseGradePoint(row, 'B')).toThrow(/notches/);
    const preview = previewGradeEdit(row, 'B', change(8));
    const transient = markOverlay(gradeScene(row, undefined, preview), art);
    expect(transient.artwork.get('L')!.features!.notches[0].at.x).toBe(32);
    const persisted = read((await roundtrip(commitGradeEdit(a.state, preview))).editable.geometry);
    const renamed = read(changeSeriesSize(read(rebaseSeries(persisted, 'S')), 'L', 'L1'));
    expect(markOverlay(gradeScene(renamed), art).artwork.get('L1')!.features!.notches[0].at.x).toBe(
      32,
    );
    expect(read(changeSeriesSize(renamed, 'L1')).sheet.marks).toEqual([]);
  });
  it('keeps the original and replaces only a witnessed drill, validates reach and size locks', () => {
    const model = read(created()),
      scene = gradeScene(model);
    const source = new Map([...art, ['L', m] as const]);
    const target = { ...notch, kind: 'drills' } as const;
    const offset = { mode: 'point', start: 'B', offset: { x: -20, y: 10 } } as const;
    const next = markPreview(model, scene, source, target, offset, 0);
    expect(next.artwork.get('L')!.features!.drills).toMatchObject([
      { at: { x: 100, y: 10 }, form: 'circle', sizeMm: 8 },
    ]);
    expect(source.get('L')!.features!.drills[0].at).toEqual({ x: 30, y: 20 });
    const stored = read(next.state);
    expect(markOverlay(gradeScene(stored), art).errors.size).toBe(1);
    const swapped = new Map(source);
    swapped.set('M', {
      features: { ...m.features!, drills: [{ ...m.features!.drills[0], at: { x: 31, y: 20 } }] },
    });
    expect(() => markPreview(stored, gradeScene(stored), swapped, target, offset, 0)).toThrow(
      /old rule/,
    );
    expect(
      markPreview(stored, gradeScene(stored), new Map(), target).state.grading?.sheets[0].marks,
    ).toBeUndefined();
    expect(() =>
      markPreview(model, scene, source, target, { ...offset, offset: { x: 100, y: 10 } }),
    ).toThrow(/outside/);
    const protectedModel = read(saveGradeSheet(next.state, { ...stored.sheet, locked: ['L'] }));
    expect(() => markPreview(protectedModel, gradeScene(protectedModel), source, target)).toThrow(
      /Unlock/,
    );
    expect(markPreview(stored, gradeScene(stored), source, target).artwork.get('L')).toBe(m);
  });
});

describe('local directions on the measured outline', () => {
  it('uses one real-world scale for both bodies regardless of slot order or origin', () => {
    const a = Float32Array.of(0, 0, 0, 0, 1.64, 0);
    const b = Float32Array.of(0, -0.6, 0, 0, 1.28, 0);
    expect(fittingHeight([a, b])).toBeCloseTo(1.88);
    expect(fittingHeight([b, a])).toBeCloseTo(1.88);
    expect(fittingHeight([a, a])).toBeCloseTo(1.64);
    expect(fittingHeight([a, new Float32Array()])).toBeUndefined();
    expect(fittingHeight([a, Float32Array.of(0, NaN, 0)])).toBeUndefined();
  });
  it('keeps distinct fitting sizes, checks the assembly source and limits the linked camera', () => {
    const model = read(created());
    const inputs = order.map((size) => ({ size, fixture: model.fixture }));
    expect(pairedSizes(inputs).map((e) => e.size)).toEqual(['XS', 'XL']);
    expect(pairedSizes(inputs, 'L', 'M').map((e) => e.size)).toEqual(['L', 'M']);
    expect(pairedSizes(inputs, 'XL', 'XL').map((e) => e.size)).toEqual(['XL', 'L']);
    expect(pairedSizes(inputs.slice(0, 1))).toEqual([]);
    const fixture = model.fixture;
    expect(fittingIssue(fixture, model.workspace, 'M', fixture, model.workspace)).toBeUndefined();
    expect(fittingIssue(fixture, model.workspace, 'L', fixture, model.workspace)).toMatch(
      /different size/,
    );
    expect(fittingIssue(fixture, model.workspace, 'M', { ...fixture }, model.workspace)).toMatch(
      /changed/,
    );
    const view = moveOrbit({ yaw: 0, pitch: 0, zoom: 1 }, 50, -500, 10);
    expect(view).toEqual({ yaw: -0.5, pitch: -1.25, zoom: 4 });
    expect(moveOrbit(view, -50, 125, 0.25)).toEqual({ yaw: 0, pitch: 0, zoom: 1 });
  });
  it('lowers a point or moves a whole straight edge by millimetres without changing the base', () => {
    const model = read(created());
    const down = previewDirection(
      model,
      'B',
      'L',
      { kind: 'down', side: 'after' },
      8,
      'only',
      new Map(),
    );
    expect(down.changes.get('L')![2]).toEqual({ x: 120, y: -8 });
    expect([...down.changes.keys()]).toEqual(['L']);
    const shifted = previewDirection(
      model,
      'B',
      'L',
      { kind: 'parallel', side: 'after' },
      5,
      'outward',
      new Map(),
    );
    for (const size of ['L', 'XL']) {
      expect(shifted.changes.get(size)!.slice(2, 4)).toEqual([
        { x: 125, y: 0 },
        { x: 125, y: 100 },
      ]);
    }
    expect(model.rings.get('M')!.outline).toEqual(outline);
    expect(() =>
      previewDirection(model, 'B', 'M', { kind: 'down', side: 'after' }, 8, 'only', new Map()),
    ).toThrow(/base/);
  });
  it('locates by cut distance across bends and the closing edge, even with reverse winding', () => {
    const model = read(created());
    const hit = pointAlongCut(model, 'L', 'B', 'before', 60);
    expect(hit.at).toEqual({ x: 60, y: 0 });
    expect(hit.segment).toEqual({ index: 0, t: 0.75 });
    const next = read(insertGradePoint(model, 'D', hit.segment!.index, hit.segment!.t));
    expect(pointAlongCut(next, 'L', 'B', 'before', 60).existing).toBe('D');
    expect(pointAlongCut(model, 'L', 'B', 'after', 130).at).toEqual({ x: 90, y: 100 });
    expect(pointAlongCut(model, 'L', 'A', 'before', 60).at).toEqual({ x: 0, y: 60 });
    expect(pointAlongCut(model, 'M', 'A', 'after', 80).vertex).toBe(1);
    const original = model.rings.get('L')!;
    const reversed = {
      ...original,
      outline: [...original.outline].reverse(),
      vertices: [...original.vertices].reverse(),
    };
    const alt = { ...model, rings: new Map(model.rings).set('L', reversed) };
    expect(pointAlongCut(alt, 'L', 'B', 'before', 60)).toEqual(hit);
    const independent = {
      ...alt,
      sheet: { ...alt.sheet, rows: alt.sheet.rows.map((r) => ({ ...r, lineage: undefined })) },
    };
    const measured = pointAlongCut(independent, 'L', 'B', 'before', 60);
    expect(measured.at).toEqual(hit.at);
    expect(measured.segment).toBeUndefined();
    for (const n of [0, -1, 440, 441, Infinity])
      expect(() => pointAlongCut(model, 'L', 'B', 'after', n)).toThrow();
  });
  it('projects a dragged reach onto its own side in original arc millimetres', () => {
    const stations = [
      { at: { x: 10, y: 1 }, mm: 0, weight: 1 },
      { at: { x: 10, y: 31 }, mm: 15, weight: 0.4 },
      { at: { x: -30, y: 31 }, mm: 35, weight: 0 },
    ];
    expect(projectReach(stations, { x: 14, y: 11 }, 15)).toBeCloseTo(5);
    expect(projectReach(stations, { x: -20, y: 32 }, 15)).toBeCloseTo(30);
    expect(reachLocation(stations, 30)).toEqual({ x: -20, y: 31 });
    expect(projectReach(stations, { x: -60, y: 31 }, 10)).toBe(35);
    expect(projectReach(stations, { x: 16, y: -3 }, 25)).toBe(0);
    for (const mm of [0, 0.001, 14.99, 15, 23.45, 35])
      expect(projectReach(stations, reachLocation(stations, mm), mm)).toBeCloseTo(mm, 8);
  });
  it('links physical distances on unequal sides, keeps the ratio and handles reverse traversal', () => {
    const model = read(created());
    const entry = openInfluence(model, 'B', 'L');
    const guide = influenceGuide(entry);
    expect(guide.map((a) => [a.anchor, a.max])).toEqual([
      ['A', 120],
      ['C', 100],
    ]);
    expect(reachLimit(guide, 'before', true)).toBe(100);
    const linked = changeReach({ ...entry, linked: true }, guide, 'before', 60);
    expect(influenceGuide(linked).map((a) => a.mm)).toEqual([60, 60]);
    expect(linked.limits.before.fraction).toBe(0.5);
    expect(linked.limits.after.fraction).toBe(0.6);
    expect(entry.limits.before.fraction).toBe(1);
    for (const n of [101, Infinity, NaN, -1])
      expect(() => changeReach(linked, guide, 'before', n)).toThrow(/outside/);
    const saved = read(setInfluence(linked));
    const ring = saved.rings.get('L')!;
    const reversed = {
      ...ring,
      outline: [...ring.outline].reverse(),
      vertices: [...ring.vertices].reverse(),
    };
    const sheet = {
      ...saved.sheet,
      rows: saved.sheet.rows.map((r) =>
        r.size === 'L' && r.original ? { ...r, original: [...r.original].reverse() } : r,
      ),
    };
    const reoriented = { ...saved, sheet, rings: new Map(saved.rings).set('L', reversed) };
    const next = influenceGuide(openInfluence(reoriented, 'B', 'L'));
    expect(next.map((a) => [a.anchor, a.handle])).toEqual([
      ['A', { x: 60, y: 0 }],
      ['C', { x: 120, y: 60 }],
    ]);
    const zero = changeReach(linked, guide, 'after', 0);
    expect(influenceGuide(zero).map((a) => a.handle)).toEqual([outline[2], outline[2]]);
    zero.limits.before.pin = true;
    expect(influenceGuide(zero)[0].error).toMatch(/pin/);
    expect(() => setInfluence(zero)).toThrow(/pin/);
  });
  it('previews a measured kink without moving anchors and keeps the neighbouring end tangents', () => {
    const points = [
      [0, 0],
      [20, 5],
      [40, 4],
      [60, 0],
      [80, 4],
      [100, 5],
      [120, 0],
      [120, 100],
      [0, 100],
    ].map(([x, y]) => ({ x, y }));
    const input = { ...start, pieces: [{ ...start.pieces[0], outline: points }] };
    let state = addGradeCopies(input, read(input), order);
    for (const [id, i] of [
      ['A', 0],
      ['B', 3],
      ['C', 6],
    ] as const)
      state = saveGradeSheet(state, bindGradePoint(read(state), 'M', i, id));
    const model = read(state);
    const edit = previewSmooth(model, 'B', 'L', 'outward');
    expect(edit.smoothing.get('L')?.degrees).toBeGreaterThan(20);
    const updated = read(commitGradeEdit(state, edit));
    for (const size of ['L', 'XL']) {
      const ring = updated.rings.get(size)!;
      expect(joinTurn(ring, 'B')).toBeCloseTo(0, 8);
      for (const i of [0, 1, 3, 5, 6, 7, 8]) expect(ring.outline[i]).toEqual(points[i]);
    }
    expect(updated.rings.get('M')?.outline).toEqual(points);
    expect(() => previewSmooth(updated, 'B', 'L', 'only')).toThrow(/already/);
    const config = openInfluence(model, 'B', 'L');
    config.limits.before.pin = true;
    const single = previewSmooth(read(setInfluence(config)), 'B', 'L', 'only');
    expect(single.changes.get('L')![2]).toEqual(points[2]);
    config.limits.after.pin = true;
    expect(() => previewSmooth(read(setInfluence(config)), 'B', 'L', 'only')).toThrow(/Release/);
  });
  it('stores reach per point across edits and project export, and a parallel move preserves the selected span', async () => {
    const config = openInfluence(read(created()), 'B', 'L');
    config.limits.profile = 'soft';
    config.limits.before.fraction = 0.25;
    const limited = setInfluence(config);
    const model = read(limited);
    const changed = commitGradeEdit(limited, previewGradeEdit(model, 'B', change(5)));
    const archive = await roundtrip(changed);
    const restored = read(archive.editable.geometry);
    expect(restored.rings.get('L')!.outline[1]).toEqual(outline[1]);
    expect(openInfluence(restored, 'B', 'L').limits).toEqual(config.limits);
    const parallel = previewDirection(
      model,
      'B',
      'L',
      { kind: 'parallel', side: 'before' },
      4,
      'only',
      new Map(),
    );
    expect(parallel.changes.get('L')![1]).toEqual({ x: 80, y: -4 });
    config.limits.before.pin = true;
    expect(() => setInfluence(config)).toThrow(/pin/);
  });
  const art = new Map();
  const normal: DirectionSettings = { kind: 'normal', side: 'after' };
  it('distinguishes the two tangents at a corner and computes a positive outward normal after winding reversal', () => {
    const state = created();
    const model = read(state);
    expect(localDirection(model, 'B', 'L', { kind: 'tangent', side: 'before' }, art).axis).toEqual({
      x: 1,
      y: 0,
    });
    expect(localDirection(model, 'B', 'L', { kind: 'tangent', side: 'after' }, art).axis).toEqual({
      x: 0,
      y: 1,
    });
    const original = model.rings.get('L')!;
    const rings = new Map(model.rings);
    rings.set('L', {
      ...original,
      outline: [...original.outline].reverse(),
      vertices: [...original.vertices].reverse(),
    });
    const reversed = { ...model, rings };
    expect(localDirection(reversed, 'B', 'L', normal, art).axis.x).toBe(1);
    const inward = localDirection(reversed, 'B', 'L', normal, art, true);
    expect(inward.axis.x).toBe(-1);
    expect(inward.source).toMatch(/ · IN$/);
    expect(localDirection(reversed, 'B', 'L', { ...normal, side: 'before' }, art).axis.y).toBe(-1);
    const moved = previewDirection(reversed, 'B', 'L', normal, 4, 'outward', art);
    for (const size of ['L', 'XL'])
      expect(moved.changes.get(size)).toContainEqual({ x: 124, y: 0 });
  });
  it('translates a complete straight interval without changing its angle or length', () => {
    const model = read(created());
    const parallel: DirectionSettings = { kind: 'parallel', side: 'before' };
    const edit = previewDirection(model, 'B', 'L', parallel, 2.5, 'only', art);
    expect(edit.changes.get('L')!.slice(0, 3)).toEqual([
      { x: 0, y: -2.5 },
      { x: 80, y: -2.5 },
      { x: 120, y: -2.5 },
    ]);
    expect(edit.changes.get('L')![3]).toEqual(outline[3]);
    expect(edit.affected?.get('L')).toEqual(['B', 'A']);
    expect(() => previewDirection(model, 'A', 'L', parallel, 4, 'only', art)).toThrow(/corner/);
    expect(() =>
      previewDirection(model, 'B', 'L', parallel, 4, 'only', art, { kind: 'xy', anchor: 'A' }),
    ).toThrow(/Stack/);
    expect(() =>
      previewDirection(model, 'B', 'L', parallel, 4, 'only', art, undefined, 'x'),
    ).toThrow(/Unlock/);
  });
  it('shifts a curved side by 5 mm from either end and keeps the bend after reopening', async () => {
    const input = created();
    const state = {
      ...input,
      pieces: input.pieces.map((p) => ({
        ...p,
        grades: { ...p.grades, L: p.grades!.L.map((at, i) => (i === 1 ? { ...at, y: -18 } : at)) },
      })),
    };
    const model = read(state);
    const shift = (source: PieceGrading, id: string, mm: number) =>
      previewDirection(
        source,
        id,
        'L',
        { kind: 'parallel', side: id === 'A' ? 'after' : 'before' },
        mm,
        'only',
        art,
      );
    const before = model.rings.get('L')!.outline;
    const fromA = shift(model, 'A', 5);
    const fromB = shift(model, 'B', 5);
    const moved = fromB.changes.get('L')!;
    for (let i = 0; i < 3; i++) {
      expect(moved[i].y).toBeCloseTo(before[i].y - 5, 8);
      expect(moved[i].x).toBeCloseTo(before[i].x, 8);
      expect(fromA.changes.get('L')![i].y).toBeCloseTo(moved[i].y, 8);
    }
    const restored = read((await roundtrip(commitGradeEdit(state, fromB))).editable.geometry);
    const arc = (piece: PieceGrading) =>
      gradeReadings(gradeScene(piece), 'B').lengths.get('L')!.before.mm;
    expect(arc(restored)).toBeCloseTo(arc(model), 8);
    const back = shift(restored, 'A', -5).changes.get('L')!;
    before.forEach((v, i) => {
      expect(back[i].x).toBeCloseTo(v.x, 8);
      expect(back[i].y).toBeCloseTo(v.y, 8);
    });
  });
  it('uses a measured grain or explicit line and preserves a pivot distance on rotation', () => {
    const model = read(created());
    expect(() =>
      previewDirection(model, 'B', 'L', { ...normal, kind: 'grain' }, 1, 'only', art),
    ).toThrow(/grain/);
    const grain = new Map([
      ['M', { features: { grain: { a: { x: 1, y: 1 }, b: { x: 4, y: 5 } } } }],
    ]);
    const byGrain = previewDirection(
      model,
      'B',
      'L',
      { ...normal, kind: 'grain' },
      5,
      'only',
      grain,
    );
    expect(byGrain.changes.get('L')![2]).toEqual({ x: 123, y: 4 });
    const byLine = previewDirection(
      model,
      'A',
      'L',
      { ...normal, kind: 'axis', from: 'B', to: 'C' },
      -2,
      'only',
      art,
    );
    expect(byLine.changes.get('L')![0]).toEqual({ x: 0, y: -2 });
    const extend: DirectionSettings = { ...normal, kind: 'extend', from: 'A' };
    expect(previewDirection(model, 'B', 'L', extend, 3, 'only', art).changes.get('L')![2]).toEqual({
      x: 123,
      y: 0,
    });
    expect(() => previewDirection(model, 'B', 'L', extend, -120, 'only', art)).toThrow(/cross/);
    const { x, y } = previewDirection(
      model,
      'B',
      'L',
      { ...extend, kind: 'rotate' },
      5,
      'only',
      art,
    ).changes.get('L')![2];
    expect(Math.hypot(x, y)).toBeCloseTo(120, 10);
    expect((Math.atan2(y, x) * 180) / Math.PI).toBeCloseTo(5, 10);
  });
});

describe('selection and atomic grade edits', () => {
  it('identifies the affected size and short cut next to the selection, then allows a smaller move', () => {
    const state = created();
    const model = read(state);
    const move = (y: number) =>
      commitGradeEdit(state, previewGradeEdit(model, 'B', { ...change(0), value: { y } }));
    expect(() => move(99.97)).toThrow(
      'L · Cut segment too short by the selected point (0.03 mm). Try a smaller move.',
    );
    expect(read(state).rings.get('L')!.anchors.get('B')!.y).toBe(0);
    expect(read(move(95)).rings.get('L')!.anchors.get('B')!.y).toBe(95);
  });

  it('uses the destination zero and named sizes for a reflected copy from another piece', () => {
    const createdState = created();
    const changed = commitGradeEdit(
      createdState,
      previewGradeEdit(read(createdState), 'B', change(5)),
    );
    const source = rebaseSeries(read(changed), 'L');
    const withPiece = { ...source, pieces: [...source.pieces, { id: 'q', name: 'Back', outline }] };
    const other = (state: WorkspacePatternGeometry) => readPieceGrading(current(state), state, 'q');
    let state = addGradeCopies(withPiece, other(withPiece), order);
    state = saveGradeSheet(state, bindGradePoint(other(state), 'M', 0, 'P'));
    state = saveGradeSheet(state, bindGradePoint(other(state), 'M', 2, 'Q'));
    const copy: Batch = {
      points: ['Q'],
      cells: [{ size: 'L', axis: 'x' }],
      operation: 'copy point',
      mode: 'base',
      unit: 'mm',
      text: '',
      sourcePiece: 'p',
      source: 'B',
      reflect: 'y',
    };
    const next = commitGradeEdit(state, previewBatch(other(state), copy));
    expect(pointValues(other(next), 'Q').get('L')!.x).toBe(-5);
    expect(pointValues(read(next), 'B').get('M')!.x).toBe(-5);
    expect(() => previewBatch(other(state), { ...copy, source: 'Unknown' })).toThrow(/source/);
  });
  it('respects step breaks from either side and preserves them through rename and rebase', () => {
    const state = toggleStepBreak(read(created()), 'XL');
    const model = read(toggleStepBreak(read(state), 'S'));
    expect(previewGradeEdit(model, 'A', change(2)).targets).toEqual(['L']);
    expect(previewGradeEdit(model, 'A', { ...change(-2), size: 'S' }).targets).toEqual(['S']);
    const renamed = read(changeSeriesSize(model, 'XL', 'XXL'));
    const swapped = read(workspacePatternSchema.parse(rebaseSeries(renamed, 'XXL')));
    expect(swapped.sheet.breaksBefore).toEqual(['XXL', 'S']);
    expect(previewGradeEdit(swapped, 'A', change(-1)).targets).toEqual(['L', 'M', 'S']);
    const joined = read(toggleStepBreak(swapped, 'S'));
    expect(previewGradeEdit(joined, 'A', change(-1)).targets).toEqual(['L', 'M', 'S', 'XS']);
    expect(read(changeSeriesSize(joined, 'S')).sheet.breaksBefore).toEqual(['XXL']);
  });
  const batch: Batch = {
    points: ['B', 'A'],
    cells: [{ size: 'XS', axis: 'x' }],
    mode: 'step',
    unit: 'cm',
    operation: 'paste',
    text: '−0,1\t1\r\n-0.2\t\r\n\t\r\n0,3\t-0,5\r\n0.1\t0\r\n',
  };
  it('integrates in both directions, anchors two points and retains blank cells', () => {
    const state = created(),
      model = read(state);
    const snapshot = JSON.stringify(state);
    const pending = previewBatch(model, batch);
    expect(JSON.stringify(state)).toBe(snapshot);
    const next = read(workspacePatternSchema.parse(commitGradeEdit(state, pending)));
    expect(next.stale.size).toBe(0);
    for (const id of batch.points) {
      const values = pointValues(next, id);
      expect(order.map((s) => values.get(s))).toEqual([
        { x: -3, y: 10 },
        { x: -2, y: 0 },
        { x: 0, y: 0 },
        { x: 3, y: -5 },
        { x: 4, y: -5 },
      ]);
      expect(
        next.sheet.anchors.find((a) => a.id === id)!.links.filter((l) => l.exception),
      ).toHaveLength(4);
    }
    expect(next.rings.get('L')!.outline[1]).toEqual({ x: 83, y: -5 });
    expect(pointValues(next, 'C').get('L')).toEqual({ x: 0, y: 0 });
    expect(() => commitGradeEdit({ ...state }, pending)).toThrow(/changed/);
  });
  it('honours reverse ranges, units, noncontiguous cells and source axes', () => {
    let state = created();
    const cells = cellRange(read(state).sheet, { size: 'XL', axis: 'y' }, { size: 'S', axis: 'x' });
    expect(cells.map((c) => c.size + c.axis)).toEqual(['XLy', 'XLx', 'Ly', 'Lx', 'Sy', 'Sx']);
    function apply(edit: Partial<Batch>) {
      state = commitGradeEdit(
        state,
        previewBatch(read(state), { ...batch, mode: 'base', cells: [cells[0], cells[5]], ...edit }),
      );
      return pointValues(read(state), 'B');
    }
    expect(apply({ operation: 'set', unit: 'in', text: '0,5' }).get('S')!.x).toBeCloseTo(12.7);
    expect(apply({ operation: 'multiply', text: '2' }).get('XL')!.y).toBeCloseTo(25.4);
    expect(apply({ operation: 'divide', text: '2' }).get('S')!.x).toBeCloseTo(12.7);
    expect(apply({ operation: 'invert' }).get('S')!.x).toBeCloseTo(-12.7);
    expect(apply({ operation: 'copy X', cells: [cells[4]] }).get('S')!.y).toBeCloseTo(-12.7);
    expect(apply({ operation: 'add', text: '2' }).get('S')!.x).toBeCloseTo(7.3);
    expect(apply({ operation: 'subtract', text: '1' }).get('S')!.x).toBeCloseTo(-2.7);
    expect(apply({ operation: 'fill', cells: [cells[5], cells[0]] }).get('XL')!.y).toBeCloseTo(
      -2.7,
    );
    expect(apply({ operation: 'copy point', source: 'C' }).get('S')!.x).toBe(0);
    expect(pointValues(read(state), 'A').get('L')).toEqual({ x: 0, y: 0 });
  });
  it('rejects invalid batches before commit and can transpose tablet rows', () => {
    const state = created(),
      model = read(state);
    expect(
      pastedCells(model.sheet, { ...batch, text: '1\t2\n3\t4', transpose: true }).map(
        (c) => c.size + c.axis + c.value,
      ),
    ).toEqual(['XSx10', 'Sx20', 'XSy30', 'Sy40']);
    for (const text of ['1\t2\t3', '1\n2\n3', '1\tbad', '1\n2\n\n3\n4\n5', '']) {
      expect(() => previewBatch(model, { ...batch, text })).toThrow();
    }
    expect(() => previewBatch(model, { ...batch, operation: 'divide', text: '0' })).toThrow(/zero/);
    expect(() => previewBatch(model, batch, undefined, 'x')).toThrow(/axis/);
    expect(() => previewBatch(model, batch, { kind: 'xy', anchor: 'A' })).toThrow(/Stack/);
    expect(() =>
      previewBatch(read(saveGradeSheet(state, { ...model.sheet, locked: ['XL'] })), batch),
    ).toThrow(/Locked/);
    expect(pointValues(read(state), 'B').get('S')).toEqual({ x: 0, y: 0 });
  });
});

describe('grading in project geometry', () => {
  it('reopens the working curve after moving a grade point with a different reference size', async () => {
    const nodes = [
      { x: 0, y: 0, outgoing: { x: 30, y: -20 } },
      { x: 70, y: -15, incoming: { x: 25, y: 2 }, outgoing: { x: 18, y: 3 } },
      { x: 120, y: 0, incoming: { x: 15, y: 12 } },
    ];
    const edge = sampleNodes(nodes);
    const shape = [...edge, ...outline.slice(3)];
    const keys = shape.map((_, i) => 'curve-' + i);
    const path = { pieceId: 'p', sewing: false, start: keys[0], end: keys[edge.length - 1], nodes };
    const base = {
      ...start,
      pieces: [{ ...start.pieces[0], outline: shape, outlineVertexIds: keys }],
      editablePaths: [path],
    };
    let grades = addGradeCopies(base, read(base), order);
    for (const [id, i] of [
      ['shoulder', 0],
      ['side', edge.length - 1],
      ['hem', edge.length],
    ] as const) {
      grades = saveGradeSheet(grades, bindGradePoint(read(grades), 'M', i, id));
    }
    const swapped = rebaseSeries(read(grades), 'L');
    const model = read(swapped);
    const plan = previewGradeEdit(model, 'shoulder', {
      size: 'M',
      scope: 'only',
      mode: 'base',
      value: { x: -2, y: 3 },
    });
    const updated = commitGradeEdit(swapped, plan);
    const saved = (await roundtrip(updated)).editable.geometry;
    const restored = read(saved);
    expect(saved.editablePaths).toEqual(updated.editablePaths);
    const cut = current(saved).pieces[0].contours[0].vertices;
    const savedPath = saved.editablePaths![0];
    expect(recoverPath(savedPath, cut)?.nodes).toHaveLength(3);
    expect(recoverPath(path, cut)).toBeUndefined();
    expect(savedPath.nodes[0]).toMatchObject({ x: -2, y: 3 });
    expect(savedPath.nodes[1].incoming).toBeDefined();
    expect(savedPath.nodes[1].outgoing).toBeDefined();
    expect(cut.map((v) => v.vertexId)).toEqual(keys);
    expect(cut.map((v) => v.pointMm)).toEqual(plan.changes.get('M'));
    for (const size of order.filter((s) => s !== 'M'))
      expect(restored.rings.get(size)!.outline).toEqual(model.rings.get(size)!.outline);
    expect(swapped.editablePaths).toEqual([path]);
  });

  it.each(['M', 'L'])(
    'saves the actual contour once and keeps the full size run with base %s',
    async (base) => {
      const seed = created();
      const state = base === 'M' ? seed : rebaseSeries(read(seed), base);
      const before = read(state);
      const piece = before.fixture.pieces[0];
      const vertexId = piece.contours[0].vertices[2].vertexId;
      const edited = applyShirtPieceEdits(before.fixture, {
        p: {
          name: 'Front',
          ...shirtPieceDimensions(piece),
          moves: [{ vertexId, dx: 3, dy: 1, radius: 8 }],
        },
      });
      const next = saveContourChange(before.fixture, state, edited, 'p');
      const saved = (await roundtrip(next)).editable.geometry;
      const after = read(saved);
      expect(after.sheet.base).toBe(base);
      expect(after.stale.size).toBe(0);
      expect(after.rings.get('M')!.anchors.get('B')).toEqual({ x: 123, y: 1 });
      expect(after.fixture.gradeContours.get('p')!.get('M')).toEqual(after.rings.get('M')!.outline);
      expect(after.fixture.gradeDimensions.get('p')!.get('M')?.widthMm).toBe(123);
      expect(
        after.sheet.anchors.find((a) => a.id === 'B')!.links.find((l) => l.size === 'M'),
      ).toMatchObject({ vertexId, exception: true });
      expect(after.sheet.anchors.find((a) => a.id === 'A')).toEqual(
        before.sheet.anchors.find((a) => a.id === 'A'),
      );
      for (const size of order.filter((s) => s !== 'M'))
        expect(after.rings.get(size)!.outline).toEqual(before.rings.get(size)!.outline);
      expect(saveContourChange(after.fixture, saved, edited, 'p')).toBe(saved);
      expect(read(state).rings.get('M')!.anchors.get('B')).toEqual({ x: 120, y: 0 });
    },
  );

  it('checks both the cut and the moved stitch line after reopening the project', async () => {
    const seed = created();
    const sewing = [
      { x: 5, y: 5 },
      { x: 115, y: 5 },
      { x: 115, y: 95 },
      { x: 5, y: 95 },
    ];
    const state = { ...seed, pieces: seed.pieces.map((p) => ({ ...p, sewing })) };
    const original = current(state);
    const piece = original.pieces[0];
    const edited = applyShirtPieceEdits(original, {
      p: {
        name: 'Front',
        ...shirtPieceDimensions(piece),
        moves: [{ vertexId: piece.contours[0].vertices[2].vertexId, dx: 3, dy: 1, radius: 25 }],
      },
    });
    const next = saveContourChange(original, state, edited, 'p');
    const saved = (await roundtrip(next)).editable.geometry;
    const stitch = saved.boundaryEdits?.find((e) => e.role === 'sewing-boundary');
    expect(stitch?.points[1]).toBeDefined();
    expect(stitch?.points[1]).not.toEqual(sewing[1]);
    assertContourPreview(edited, current(saved));
    const noStitch = current({
      ...saved,
      boundaryEdits: saved.boundaryEdits?.filter((e) => e.role !== 'sewing-boundary'),
    });
    expect(() => assertContourPreview(edited, noStitch)).toThrow(/stitch line/);
  });

  it('keeps interpolated points virtual and rejects a locked or stale contour', () => {
    const state = insertGradePoint(read(created()), 'D', 1, 0.5);
    const before = read(state);
    const piece = before.fixture.pieces[0];
    const vertexId = piece.contours[0].vertices[2].vertexId;
    const edited = applyShirtPieceEdits(before.fixture, {
      p: {
        name: 'Front',
        ...shirtPieceDimensions(piece),
        moves: [{ vertexId, dx: 4, dy: 0, radius: 8 }],
      },
    });
    const after = read(saveContourChange(before.fixture, state, edited, 'p'));
    expect(after.sheet.stations).toEqual(before.sheet.stations);
    expect(after.fixture.pieces[0].contours[0].vertices).toHaveLength(outline.length);
    expect(after.rings.get('M')!.anchors.get('D')).toEqual({ x: 102, y: 0 });
    expect(after.stale.size).toBe(0);
    const locked = saveGradeSheet(state, { ...before.sheet, locked: ['M'] });
    expect(() => saveContourChange(before.fixture, locked, edited, 'p')).toThrow(/Unlock M/);
    const stale = structuredClone(before.sheet);
    stale.anchors[0].links.find((l) => l.size === 'M')!.at.x += 5;
    expect(() =>
      saveContourChange(before.fixture, saveGradeSheet(state, stale), edited, 'p'),
    ).toThrow(/Review/);
  });

  it('moves grading zero without touching outlines and edits the former base by its physical IDs', () => {
    const state = created();
    const first = commitGradeEdit(state, previewGradeEdit(read(state), 'B', change(12)));
    const before = read(first);
    const swapped = rebaseSeries(before, 'L');
    const after = read(workspacePatternSchema.parse(swapped));
    expect(after.sheet.base).toBe('L');
    expect(after.sheet.projectSize).toBe('M');
    const deskLocked = saveGradeSheet(swapped, { ...after.sheet, locked: ['M'] });
    const movedDesk = {
      ...deskLocked,
      pieces: deskLocked.pieces.map((p) => ({
        ...p,
        outline: p.outline.map((v) => ({ ...v, x: v.x + 1 })),
      })),
    };
    expect(() =>
      syncSymmetryContours(current(deskLocked), current(movedDesk), movedDesk, [], deskLocked),
    ).toThrow(/Locked grade/);
    const inserted = read(insertGradePoint(after, 'D', 1, 0.4));
    expect(inserted.stale.size).toBe(0);
    expect(inserted.sheet.anchors.find((p) => p.id === 'D')?.links).toHaveLength(5);
    expect(inserted.rings.get('M')?.outline.length).toBe(outline.length + 1);
    for (const size of order)
      expect(after.rings.get(size)?.outline).toEqual(before.rings.get(size)?.outline);
    expect(pointValues(after, 'B').get('M')?.x).toBe(-12);
    expect(pointValues(after, 'B').get('L')?.x).toBe(0);
    expect(() => previewGradeEdit(after, 'B', change(2))).toThrow(/base/);
    const saved = commitGradeEdit(
      after.workspace,
      previewGradeEdit(after, 'B', { size: 'M', scope: 'only', mode: 'base', value: { x: -7 } }),
    );
    const fixed = read(saved);
    expect(fixed.stale.size).toBe(0);
    expect(pointValues(fixed, 'B').get('M')?.x).toBe(-7);
    expect(fixed.rings.get('L')?.outline).toEqual(before.rings.get('L')?.outline);
    expect(current(saved).pieces[0].contours[0].vertices[2].pointMm.x).toBe(125);
    expect(saved.pieces[0].grades?.M).toBeUndefined();
    expect(pointValues(read(rebaseSeries(fixed, 'M')), 'B').get('L')?.x).toBe(7);
    const locked = saveGradeSheet(state, { ...read(state).sheet, locked: ['L'] });
    expect(() => rebaseSeries(read(locked), 'L')).toThrow(/Unlock/);
  });
  it('updates both halves of a linked size and refuses partial deletion', () => {
    const partner = copyWorkspacePatternPiece(current(start), 'p', 'Mirror', 'x');
    const state: WorkspacePatternGeometry = {
      ...start,
      pieces: [...start.pieces, partner],
      symmetryLinks: [{ a: 'p', b: partner.id, sewing: false }],
    };
    const sync = (before: WorkspacePatternGeometry, after: WorkspacePatternGeometry) =>
      syncSymmetryContours(current(before), current(after), after, before.symmetryLinks!, before);
    const copied = sync(state, addGradeCopies(state, read(state), order));
    const right = gradeSheetFor(current(copied), copied, partner.id);
    const protectedState = saveGradeSheet(copied, { ...right, locked: ['L'] });
    expect(() => changeSeriesSize(read(protectedState), 'L')).toThrow(/Locked/);
    expect(() => changeSeriesSize(read(copied), 'M')).toThrow(/base/);
    expect(() => changeSeriesSize(read(copied), 'L', 'XL')).toThrow(/exists/);
    const rename = sync(copied, changeSeriesSize(read(copied), 'L', 'LG'));
    for (const piece of rename.pieces) {
      expect(piece.grades?.LG).toBeDefined();
      expect(piece.grades?.L).toBeUndefined();
    }
    const remove = sync(rename, changeSeriesSize(read(rename), 'LG'));
    expect(remove.pieces.every((p) => !p.grades?.LG)).toBe(true);
    expect(read(remove).sheet.sizes).toEqual(['XS', 'S', 'M', 'XL']);
    expect(read(copied).sheet.sizes).toEqual(order);
  });
  it('inserts, extrapolates, and leaves blanks without changing any existing cut', () => {
    const state = created();
    const before = commitGradeEdit(
      state,
      previewGradeEdit(read(state), 'B', { ...change(12), scope: 'only' }),
    );
    const middle = ['XS', 'S', 'M', 'M1', 'M2', 'L', 'XL'];
    const next = buildSeries(read(before), middle, 'between');
    const model = read(workspacePatternSchema.parse(next));
    const offsets = pointValues(model, 'B');
    expect(offsets.get('M1')?.x).toBeCloseTo(4);
    expect(offsets.get('M2')?.x).toBeCloseTo(8);
    expect(model.stale.size).toBe(0);
    expect(model.sheet.rows.find((r) => r.size === 'M1')?.derived).toEqual({
      from: 'M',
      to: 'L',
      fraction: 1 / 3,
    });
    for (const size of order)
      expect(model.rings.get(size)?.outline).toEqual(read(before).rings.get(size)?.outline);
    const outer = buildSeries(model, ['XXS', ...middle, 'XXL'], 'extend');
    expect(pointValues(read(outer), 'B').get('XXL')?.x).toBeCloseTo(-12);
    expect(read(outer).rings.has('XXS')).toBe(true);
    const gap = buildSeries(model, [...middle, 'XXL'], 'gap');
    expect(read(gap).sheet.sizes).toContain('XXL');
    expect(read(gap).rings.has('XXL')).toBe(false);
    const filled = buildSeries(read(gap), [...middle, 'XXL'], 'extend', 'XXL');
    expect(pointValues(read(filled), 'B').get('XXL')?.x).toBeCloseTo(-12);
    expect(() => buildSeries(read(filled), [...middle, 'XXL'], 'copy', 'XXL')).toThrow(
      /missing size/,
    );
    expect(() => buildSeries(read(gap), [...middle, 'XXL', '3XL'], 'extend')).toThrow(/outlines/);
    expect(() => seriesIntervals(middle, order, 'extend')).toThrow(/Between/);
    expect(() => seriesIntervals([...order, 'XL'], order, 'copy')).toThrow(/exactly once/);
    expect(() => seriesIntervals(['M', 'L'], ['M'], 'between')).toThrow(/two measured/);
    expect(() => seriesIntervals(['S', 'M', 'XS', 'L', 'XL', 'XXL'], order, 'extend')).toThrow(
      /order/,
    );
    const adjusted = commitGradeEdit(
      next,
      previewGradeEdit(read(next), 'B', { ...change(7), scope: 'only', size: 'M1' }),
    );
    expect(pointValues(read(adjusted), 'B').get('M1')?.x).toBeCloseTo(7);
    expect(pointValues(read(adjusted), 'B').get('M2')?.x).toBeCloseTo(8);
  });
  it('samples unequal reversed rings only within corresponding intervals', () => {
    const ring = (coords: number[][], labels: string[]) => ({
      outline: coords.map(([x, y]) => ({ x, y })),
      vertices: labels,
      bindings: new Map(labels.filter((s) => !s.startsWith('_')).map((s) => [s, s])),
    });
    const a = ring(
      [
        [0, 0],
        [100, 0],
        [100, 50],
        [0, 50],
      ],
      ['A', 'B', 'C', 'D'],
    );
    const b = ring(
      [
        [0, 60],
        [120, 60],
        [120, 0],
        [60, 0],
        [0, 0],
      ],
      ['D', 'C', 'B', '_between', 'A'],
    );
    const blend = blendMeasured(a, b, 0.5);
    expect(blend.indices.get('B')).toBe(2);
    expect(blend.points).toEqual([
      { x: 0, y: 0 },
      { x: 55, y: 0 },
      { x: 110, y: 0 },
      { x: 110, y: 55 },
      { x: 0, y: 55 },
    ]);
    const swapped = new Map(b.bindings);
    swapped.set('B', 'C');
    swapped.set('C', 'B');
    expect(() => blendMeasured(a, { ...b, bindings: swapped }, 0.5)).toThrow(/order/);
    swapped.delete('A');
    expect(() => blendMeasured(a, { ...b, bindings: swapped }, 0.5)).toThrow(/Match/);
  });
  it('orders only visible coincident sizes, using the Stack frame of each', () => {
    const state = created();
    const next = commitGradeEdit(state, previewGradeEdit(read(state), 'B', change(5)));
    const plain = gradeScene(read(next));
    const aligned = gradeScene(read(next), { kind: 'xy', anchor: 'B' });
    const visible = ['M', 'L', 'XL'];
    const broken = pointTrace(aligned, ['XS', 'M', 'L'], 'B');
    expect(broken[1].from).toBeUndefined();
    expect(broken[2].from).toEqual(broken[2].at);
    expect(overlappingSizes(plain, visible, 'L', { x: 125, y: 0 }, 0.1)).toEqual(['L', 'XL']);
    expect(overlappingSizes(aligned, visible, 'L', { x: 120, y: 0 }, 0.1)).toEqual([
      'L',
      'M',
      'XL',
    ]);
  });
  it('distinguishes a dense pick from an exact, isolated vertex and projects the closing edge', () => {
    expect(closestSegment(outline, { x: -2, y: 25 })).toMatchObject({
      index: 4,
      t: 0.75,
      at: { x: 0, y: 25 },
    });
    expect(vertexChoices(outline, { x: 79, y: 0 }, 1, true)).toEqual([1]);
    expect(vertexChoices(outline, { x: 99, y: 0 }, 1, true)).toEqual([1, 2]);
    expect(vertexChoices(outline, { x: 99, y: 0 }, 1, false)).toEqual([1]);
  });
  it('splits a grade span without changing the physical base, its seam stations or prior values', () => {
    const state = created();
    const initial = commitGradeEdit(state, previewGradeEdit(read(state), 'B', change(5)));
    const before = current(initial).pieces[0].contours[0].vertices;
    const updated = insertGradePoint(read(initial), 'D', 1, 0.25);
    const second = workspacePatternSchema.parse(insertGradePoint(read(updated), 'E', 1, 0.5));
    const model = read(second);
    expect(current(second).pieces[0].contours[0].vertices).toEqual(before);
    expect(model.stale.size).toBe(0);
    expect(model.rings.get('M')?.anchors.get('D')).toEqual({ x: 90, y: 0 });
    expect(model.rings.get('M')?.anchors.get('E')).toEqual({ x: 85, y: 0 });
    expect(pointValues(model, 'D').size).toBe(order.length);
    expect(pointValues(model, 'B')).toEqual(pointValues(read(initial), 'B'));
    const moved = commitGradeEdit(second, previewGradeEdit(model, 'D', change(2)));
    expect(pointValues(read(moved), 'D').get('L')?.x).toBeCloseTo(2);
    const dropped = saveGradeSheet(moved, releaseGradePoint(read(moved), 'D'));
    expect(read(dropped).rings.get('L')?.outline).toEqual(read(moved).rings.get('L')?.outline);
    expect(pointValues(read(dropped), 'D').size).toBe(0);
    expect(() => insertGradePoint(model, 'F', 1, 1)).toThrow(/between/);
  });
  it('keeps a locked size intact and permits explicit rematching on an unlocked size', () => {
    const state = created();
    const locked = saveGradeSheet(state, { ...read(state).sheet, locked: ['L'] });
    const model = read(insertGradePoint(read(locked), 'D', 4, 0.5));
    expect(model.rings.get('L')!.outline).toEqual(outline);
    expect(pointValues(model, 'D').has('L')).toBe(false);
    expect(() => releaseGradePoint(model, 'A')).toThrow(/Unlock/);
    const removed = saveGradeSheet(model.workspace, releaseGradePoint(model, 'D', 'XL'));
    expect(pointValues(read(removed), 'D').has('XL')).toBe(false);
    const rematched = saveGradeSheet(removed, bindGradePoint(read(removed), 'XL', 5, 'D'));
    expect(pointValues(read(rematched), 'D').get('XL')).toEqual({ x: 0, y: 0 });
  });
  it('names the sizes of the pending point without changing the source or including locked copies', () => {
    const state = created();
    const model = read(saveGradeSheet(state, { ...read(state).sheet, locked: ['L'] }));
    const before = JSON.stringify(model.workspace);
    for (const mm of [60, 80]) {
      const target = pointAlongCut(model, 'M', 'A', 'after', mm);
      const plan = prepareGradePoint(model, 'D', target);
      expect(plan.sizes).toEqual(['XS', 'S', 'M', 'XL']);
      expect(plan.mirror).toBeUndefined();
      expect(new Set(pointValues(read(plan.next), 'D').keys())).toEqual(new Set(plan.sizes));
      expect(JSON.stringify(model.workspace)).toBe(before);
    }
  });
  it('reflects an inserted station between copies and keeps it editable on the partner', () => {
    const pair = copyWorkspacePatternPiece(current(start), 'p', 'Mirror', 'x');
    const state: WorkspacePatternGeometry = {
      ...start,
      pieces: [...start.pieces, pair],
      symmetryLinks: [{ a: 'p', b: pair.id, sewing: false }],
    };
    const sync = (before: WorkspacePatternGeometry, after: WorkspacePatternGeometry) =>
      syncSymmetryContours(current(before), current(after), after, before.symmetryLinks!, before);
    const copies = sync(state, addGradeCopies(state, read(state), order));
    const plan = prepareGradePoint(read(copies), 'D', { segment: { index: 1, t: 0.3 } });
    expect(plan.mirror).toBe(pair.id);
    expect(plan.sizes).toEqual(order);
    const first = sync(copies, plan.next);
    const second = sync(first, insertGradePoint(read(first), 'E', 4, 0.5));
    const moved = sync(
      second,
      commitGradeEdit(second, previewGradeEdit(read(second), 'D', change(2))),
    );
    const partner = readPieceGrading(current(moved), moved, pair.id);
    expect(partner.stale.size).toBe(0);
    expect(pointValues(partner, 'D').get('L')?.x).toBeCloseTo(-2);
    const reversed = sync(
      moved,
      commitGradeEdit(moved, previewGradeEdit(partner, 'D', change(-3))),
    );
    expect(pointValues(read(reversed), 'D').get('L')?.x).toBeCloseTo(3);
  });
  it('keeps only the previous moved contours across lock changes, including undo', () => {
    const state = created();
    const first = read(state);
    const updated = commitGradeEdit(state, previewGradeEdit(first, 'B', change(3)));
    const next = read(updated);
    const prior = priorOutlines(first, next);
    expect([...(prior?.keys() ?? [])]).toEqual(['L', 'XL']);
    expect(prior?.get('L')).toEqual(outline);
    const locked = saveGradeSheet(updated, { ...next.sheet, locked: ['XL'] });
    expect(priorOutlines(next, read(locked), prior)).toBe(prior);
    expect(priorOutlines(next, first, prior)?.get('L')).toEqual(next.rings.get('L')?.outline);
    expect(priorOutlines(next, undefined, prior)).toBeUndefined();
  });
  it('does not borrow a sewing line from another size for a cut-only copy', () => {
    const fixture = current(created());
    const source = new Map([['S', { sewing: outline }]]);
    const marks = gradeArtwork({ ...fixture, gradeArtwork: new Map([['p', source]]) }, 'p', 'M');
    expect(hasArtwork('sewing', marks.get('S'))).toBe(true);
    expect(hasArtwork('sewing', marks.get('L'))).toBe(false);
    expect(hasArtwork('notches', marks.get('S'))).toBe(false);
    expect(source.has('M')).toBe(false);
  });
  it('repeats an outward step, copies just X and inverts a pair from one snapshot', () => {
    const state = created();
    const edit = { size: 'L', mode: 'base', scope: 'only', value: { x: 4, y: 2 } } as const;
    const changed = commitGradeEdit(state, previewGradeEdit(read(state), 'B', edit));
    const command = {
      size: 'L',
      scope: 'outward',
      mode: 'base',
      axes: 'xy',
      transform: 'repeat',
    } as const;
    const repeated = commitGradeEdit(changed, previewPointCommand(read(changed), 'B', command));
    expect(pointValues(read(repeated), 'B').get('XL')).toEqual({ x: 8, y: 4 });
    const copied = commitGradeEdit(
      repeated,
      previewPointCommand(read(repeated), 'C', {
        ...command,
        transform: 'copy',
        source: 'B',
        axes: 'x',
        mode: 'step',
      }),
    );
    expect(pointValues(read(copied), 'C').get('L')).toEqual({ x: 4, y: 0 });
    expect(pointValues(read(copied), 'C').get('XL')).toEqual({ x: 8, y: 0 });
    const inverted = commitGradeEdit(
      copied,
      previewPointCommand(read(copied), 'B', { ...command, transform: 'invert', mode: 'step' }),
    );
    expect(pointValues(read(inverted), 'B').get('L')).toEqual({ x: -4, y: -2 });
    expect(pointValues(read(inverted), 'B').get('XL')).toEqual({ x: -8, y: -4 });
    const locked = saveGradeSheet(repeated, { ...read(repeated).sheet, locked: ['XL'] });
    expect(() => previewPointCommand(read(locked), 'B', command)).toThrow(/Locked/);
    expect(() =>
      previewPointCommand(read(repeated), 'B', command, { kind: 'xy', anchor: 'B' }),
    ).toThrow(/Stack/);
    expect(pointValues(read(repeated), 'B').get('XL')).toEqual({ x: 8, y: 4 });
  });
  it('uses the same draft for numbers and arc lengths while the lens origin stays still', () => {
    const model = read(created());
    const frame = { kind: 'right' } as const;
    const before = gradeScene(model, frame);
    const preview = previewGradeEdit(model, 'B', change(12), frame);
    const scene = gradeScene(model, frame, preview);
    const table = gradeReadings(scene, 'B');
    expect(table.values.get('L')).toEqual({ x: 12, y: 0 });
    expect(table.values.get('XL')).toEqual({ x: 12, y: 0 });
    expect(table.lengths.get('L')?.before.mm).toBeCloseTo(132);
    const part = gradeSpan(scene, table, { size: 'L', side: 'before' });
    expect(part?.delta).toBeCloseTo(12);
    expect(part?.points).toHaveLength(3);
    expect(part?.points.at(-1)).toEqual({ x: 0, y: 0 });
    expect(table.lengths.get('S')?.before.mm).toBeCloseTo(120);
    expect(scene.rows.get('L')?.frame).toEqual(before.rows.get('L')?.frame);
    expect(scene.rows.get('L')?.source.anchors.get('B')).toEqual({ x: 120, y: 0 });
    expect(scene.rows.get('L')?.ring.anchors.get('B')).toEqual({ x: 132, y: 0 });
    expect(gradeReadings(gradeScene(read(created()), frame, preview), 'B').values.get('L')?.x).toBe(
      0,
    );
  });
  it('creates a series, stages an outward move, preserves an independent base and allows an exact inverse', () => {
    const state = created();
    const preview = previewGradeEdit(read(state), 'B', change(12));
    expect(preview.targets).toEqual(['L', 'XL']);
    expect(read(state).rings.get('L')?.outline).toEqual(outline);
    const saved = commitGradeEdit(state, preview);
    expect(saved.pieces[0].outline).toBe(outline);
    expect(pointValues(read(saved), 'B').get('XL')).toEqual({ x: 12, y: 0 });
    expect(pointValues(read(saved), 'B').get('S')).toEqual({ x: 0, y: 0 });
    expect(() => commitGradeEdit(saved, preview)).toThrow(/project changed/);
    const reset = commitGradeEdit(saved, previewGradeEdit(read(saved), 'B', change(0)));
    expect(read(reset).rings.get('L')?.outline).toEqual(outline);
    expect(() =>
      previewGradeEdit(read(saved), 'B', change(9), { kind: 'xy', anchor: 'B' }),
    ).toThrow(/Stack/);
  });
  it('keeps confirmations and locks in an actual project archive', async () => {
    const state = created();
    const changed = commitGradeEdit(state, previewGradeEdit(read(state), 'B', change(8)));
    const geometry = saveGradeSheet(changed, { ...read(changed).sheet, locked: ['XL'] });
    const archive = await roundtrip(geometry);
    const reopened = read(archive.editable.geometry);
    expect(archive.project.gradeSizes).toEqual(order);
    expect(reopened.sheet.sizes).toEqual(order);
    expect(reopened.sheet.locked).toEqual(['XL']);
    expect(reopened.stale.size).toBe(0);
    expect(pointValues(reopened, 'B').get('L')).toEqual({ x: 8, y: 0 });
    expect(() => previewGradeEdit(reopened, 'B', change(5))).toThrow(/XL/);
  });
  it('requires explicit links on existing sizes including equal-length rings', () => {
    const measured = [...outline.slice(2), ...outline.slice(0, 2)];
    let state: WorkspacePatternGeometry = {
      ...start,
      pieces: [{ ...start.pieces[0], grades: { L: measured } }],
    };
    for (const [id, i] of [
      ['A', 0],
      ['B', 2],
      ['C', 3],
    ] as const) {
      state = saveGradeSheet(state, bindGradePoint(read(state), 'M', i, id));
    }
    expect(pointValues(read(state), 'B').has('L')).toBe(false);
    expect(() => previewGradeEdit(read(state), 'B', change(1))).toThrow(/Match/);
    for (const [id, i] of [
      ['A', 3],
      ['B', 0],
      ['C', 1],
    ] as const) {
      state = saveGradeSheet(state, bindGradePoint(read(state), 'L', i, id));
    }
    const next = commitGradeEdit(state, previewGradeEdit(read(state), 'B', change(9)));
    expect(next.pieces[0].grades?.L[0]).toEqual({ x: 129, y: 0 });
    expect(state.pieces[0].grades?.L[0]).toEqual({ x: 120, y: 0 });
    const stale = { ...next, pieces: [{ ...next.pieces[0], grades: { L: measured } }] };
    expect(read(stale).stale.has('L')).toBe(true);
    expect(pointValues(read(stale), 'B').has('L')).toBe(false);
    expect(bindingRepairs(read(stale))).toContainEqual({ size: 'L', id: 'B' });
    const fixed = saveGradeSheet(stale, bindGradePoint(read(stale), 'L', 0, 'B'));
    expect(pointValues(read(fixed), 'B').get('L')).toEqual({ x: 0, y: 0 });
    expect(bindingRepairs(read(fixed))).not.toContainEqual({ size: 'L', id: 'B' });
    const loose = saveGradeSheet(fixed, releaseGradePoint(read(fixed), 'B', 'L'));
    expect(bindingRepairs(read(loose), { kind: 'xy', anchor: 'B' })).toContainEqual({
      size: 'L',
      id: 'B',
    });
  });
  it('applies imported edits as overlays and recomputes dimensions without mutating source sizes', () => {
    const source = current(start);
    const empty: WorkspacePatternGeometry = { removed: [], pieces: [] };
    const load = (state: WorkspacePatternGeometry) =>
      readPieceGrading(applyWorkspacePattern(source, state), state, 'p');
    let state = addGradeCopies(empty, load(empty), order);
    for (const [id, index] of [
      ['A', 0],
      ['B', 2],
      ['C', 3],
    ] as const) {
      state = saveGradeSheet(state, bindGradePoint(load(state), 'M', index, id));
    }
    const next = commitGradeEdit(state, previewGradeEdit(load(state), 'B', change(11)));
    const restored = workspacePatternSchema.parse(JSON.parse(JSON.stringify(next)));
    expect(restored.pieces).toHaveLength(0);
    expect(
      applyWorkspacePattern(source, restored).gradeDimensions.get('p')?.get('XL')?.widthMm,
    ).toBe(131);
    expect(source.gradeContours.has('p')).toBe(false);
    expect(pointValues(load(restored), 'B').get('L')?.x).toBe(11);
  });
  it('rejects reflection onto a protected size before any partner mutation', () => {
    const pair = copyWorkspacePatternPiece(current(start), 'p', 'Mirror', 'x');
    const state: WorkspacePatternGeometry = {
      ...start,
      pieces: [...start.pieces, pair],
      symmetryLinks: [{ a: 'p', b: pair.id, sewing: false }],
    };
    const proposed = addGradeCopies(state, read(state), order);
    const next = syncSymmetryContours(
      current(state),
      current(proposed),
      proposed,
      state.symmetryLinks!,
      state,
    );
    const sheet = gradeSheetFor(current(next), next, pair.id);
    const protectedState = saveGradeSheet(next, { ...sheet, locked: ['L'] });
    const modified = {
      ...protectedState,
      pieces: protectedState.pieces.map((piece) =>
        piece.id === 'p'
          ? { ...piece, grades: { ...piece.grades, L: outline.map((p) => ({ ...p, x: p.x + 1 })) } }
          : piece,
      ),
    };
    expect(() =>
      syncSymmetryContours(
        current(protectedState),
        current(modified),
        modified,
        state.symmetryLinks!,
        protectedState,
      ),
    ).toThrow(/Locked grade/);
    expect(current(protectedState).gradeContours.get('p')?.get('L')).toEqual(outline);
  });
  it('keeps editable point identities on both sides after a mirrored edit and the reverse edit', () => {
    const pair = copyWorkspacePatternPiece(current(start), 'p', 'Mirror', 'x');
    let initial: WorkspacePatternGeometry = {
      ...start,
      pieces: [...start.pieces, pair],
      symmetryLinks: [{ a: 'p', b: pair.id, sewing: false }],
    };
    const sync = (before: WorkspacePatternGeometry, after: WorkspacePatternGeometry) =>
      syncSymmetryContours(current(before), current(after), after, before.symmetryLinks!, before);
    initial = sync(initial, addGradeCopies(initial, read(initial), order));
    for (const [id, i] of [
      ['A', 0],
      ['B', 2],
      ['C', 3],
    ] as const) {
      initial = saveGradeSheet(initial, bindGradePoint(read(initial), 'M', i, id));
    }
    const copied = initial;
    const preview = previewGradeEdit(read(copied), 'B', change(5));
    expect(preview.pieces).toEqual(['p', pair.id]);
    const first = sync(copied, commitGradeEdit(copied, preview));
    const partner = readPieceGrading(current(first), first, pair.id);
    expect(pointValues(partner, 'B').get('L')).toEqual({ x: -5, y: 0 });
    expect(pointValues(partner, 'B').get('S')).toEqual({ x: 0, y: 0 });
    expect(partner.stale.size).toBe(0);
    const swapped = rebaseSeries(read(first), 'L');
    const shifted = sync(
      swapped,
      commitGradeEdit(swapped, previewGradeEdit(read(swapped), 'B', { ...change(-3), size: 'M' })),
    );
    const reflected = readPieceGrading(current(shifted), shifted, pair.id);
    expect(reflected.stale.size).toBe(0);
    expect(pointValues(reflected, 'B').get('M')?.x).toBeCloseTo(3);
    expect(pointValues(reflected, 'B').get('XS')?.x).toBeCloseTo(3);
    expect(pointValues(read(shifted), 'B').get('M')?.x).toBeCloseTo(-3);
    const locked = saveGradeSheet(first, { ...partner.sheet, locked: ['XL'] });
    expect(() => previewGradeEdit(read(locked), 'B', change(9))).toThrow(/Locked grade/);
    const reverse = previewGradeEdit(partner, 'B', { ...change(-7), scope: 'only' });
    const second = sync(first, commitGradeEdit(first, reverse));
    expect(pointValues(read(second), 'B').get('L')).toEqual({ x: 7, y: 0 });
    expect(pointValues(read(second), 'B').get('XL')).toEqual({ x: 5, y: 0 });
    expect(read(second).stale.size).toBe(0);
  });
  it('keeps older geometry usable and rejects ambiguous bindings and unsupported versions', () => {
    expect(workspacePatternSchema.parse(start)).toEqual(start);
    const state = created();
    expect(() =>
      workspacePatternSchema.parse({ ...state, grading: { ...state.grading, version: 2 } }),
    ).toThrow();
    const sheet = read(state).sheet;
    expect(() =>
      workspacePatternSchema.parse(
        saveGradeSheet(state, { ...sheet, anchors: [...sheet.anchors, sheet.anchors[0]] }),
      ),
    ).toThrow();
  });
});
