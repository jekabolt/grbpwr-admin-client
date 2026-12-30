import { beforeAll, describe, expect, it } from 'vitest';
import { readShirtDraftProject } from '../draft-project';
import { applyShirtCustomSeams } from '../sewing';
import { applyWorkspacePattern, type WorkspacePatternGeometry } from '../workspace-pieces';
import { saveGradeSheet } from './document';
import {
  addGradeCopies,
  bindGradePoint,
  commitGradeEdit,
  insertGradePoint,
  previewGradeEdit,
  readPieceGrading,
} from './operations';
import { gradeScene } from './view';
import { addHeightCell, configureHeights } from './height-series';
import { previewBatch } from './batch';
import { assemblyOffset, pairReadings, pieceSeams, pairStatus } from './pairs';
import { previewMeasurement } from './fit-measurement';
import { previewAllowance } from './allowance';
import { markPreview } from './marks';
import { gradeArtwork } from './layers';
import { makeGradeWalk, walkSample } from './walk-model';
import { patternImportDxfPhaseECadTablePieceKeyV1 as pieceKey } from '../vendor/components/managers/tech-card/components/pattern-import/phase-e-workbench-v2/cad-table-piece-layout-session-v1';

let draft: Awaited<ReturnType<typeof readShirtDraftProject>>;
beforeAll(async () => {
  draft = await readShirtDraftProject({
    kind: 'draft',
    id: '00000000-0000-0000-0000-000000000076',
    size: 'M',
    name: 'Pair checks',
  });
});
function prepared(other = true, target: number | undefined = 1, wrap = false) {
  const outline = [
    { x: 0, y: 0 },
    { x: 80, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 100 },
    { x: 0, y: 100 },
  ];
  let state: WorkspacePatternGeometry = {
    removed: [],
    pieces: ['a', 'b'].map((id) => ({ id, name: id, outline })),
  };
  const read = (id: string) =>
    readPieceGrading(applyWorkspacePattern(draft.fixture, state), state, id);
  for (const id of other ? ['a', 'b'] : ['a']) state = addGradeCopies(state, read(id), ['M', 'L']);
  for (const i of [0, 2, 3])
    state = saveGradeSheet(state, bindGradePoint(read('a'), 'M', i, 'P' + i));
  const measure = (s = state, delta = 0, goal: number | undefined = target) => {
    const fixture = applyWorkspacePattern(draft.fixture, s);
    const sides = fixture.pieces.map((p) => {
      const v = p.contours[0].vertices;
      return {
        pieceId: p.pieceId,
        from: v[wrap ? 4 : 0].vertexId,
        to: v[wrap ? 1 : 2].vertexId,
        crossesOrigin: wrap,
      };
    });
    const joined = applyShirtCustomSeams(fixture, [
      {
        id: 'seam',
        name: 'Top join',
        a: sides[0],
        b: sides[1],
        direction: 'same',
        plannedRatio: goal || undefined,
        stitchOn: 'cut',
      },
    ]);
    const model = readPieceGrading(fixture, s, 'a');
    const change = delta
      ? previewGradeEdit(model, 'P2', {
          mode: 'base',
          scope: 'only',
          size: 'L',
          value: { x: delta },
        })
      : undefined;
    const scene = gradeScene(model, { kind: 'xy', anchor: 'P0' }, change);
    const seams = pieceSeams(joined, 'a');
    expect(seams).toHaveLength(1);
    expect(pieceSeams(joined, 'c')).toHaveLength(0);
    return { rows: pairReadings(joined, model, scene, seams[0], change), change, model, joined };
  };
  return { state, measure };
}
describe('seam diagnostics in the grading table', () => {
  it('does not walk a project-size seam across missing or different primary heights', () => {
    const { state, measure } = prepared();
    const configure = (s: WorkspacePatternGeometry, id: string, primary: number) =>
      configureHeights(
        readPieceGrading(applyWorkspacePattern(draft.fixture, s), s, id),
        primary,
        [170, 176],
      );
    const primary = (s: WorkspacePatternGeometry) => measure(s).rows.find((r) => r.size === 'M')!;
    expect(primary(state).a).toBeCloseTo(120);
    const first = configure(state, 'a', 170);
    expect(primary(first).missingHeight).toEqual({ piece: 'b', size: 'M', setupOnly: true });
    expect(primary(configure(first, 'b', 176)).missingHeight).toBeUndefined();
    for (const mismatch of [first, configure(state, 'b', 176), configure(first, 'b', 176)]) {
      const current = primary(mismatch);
      expect(current.reason).toBe('Check size and height');
      expect(current.a).toBeUndefined();
      expect(makeGradeWalk(current)).toBeUndefined();
    }
    const same = primary(configure(first, 'b', 170));
    expect(same.a).toBeCloseTo(120);
    expect(same.b).toBeCloseTo(120);
  });
  it('checks the selected height only against the same size, height and code on the other piece', () => {
    const { state, measure } = prepared();
    const read = (s: WorkspacePatternGeometry, id: string) =>
      readPieceGrading(applyWorkspacePattern(draft.fixture, s), s, id);
    const first = configureHeights(read(state, 'a'), 170, [170, 176, 182]);
    const height = addHeightCell(read(first, 'a'), 'L', 176, 'L', 'TALL');
    const row = (s: WorkspacePatternGeometry) =>
      measure(s).rows.find((r) => r.size === height.key)!;
    expect(row(height.state).reason).toMatch(/No L\/176 on b/i);
    const other = configureHeights(read(height.state, 'b'), 170, [170, 176, 182]);
    const add = (cm: number, key: string) =>
      addHeightCell(read(other, 'b'), 'L', cm, 'L', key).state;
    const reused = row(add(182, 'TALL'));
    expect(reused.a).toBeUndefined();
    expect(reused.partnerCut).toBeUndefined();
    expect(reused.missingHeight).toBeUndefined();
    expect(reused.reason).toMatch(/DXF codes for L\/176/);
    expect(row(add(176, 'SECOND')).partnerCut).toBeUndefined();
    expect(row(add(176, 'SECOND')).reason).toMatch(/DXF codes for L\/176/);
    const both = add(176, 'TALL');
    expect(row(both).partnerCut?.outline).toEqual(read(both, 'b').rings.get('TALL')!.outline);
    expect(row(both)).toMatchObject({ a: 120, b: 120, differenceMm: 0 });
    const edit = previewGradeEdit(read(both, 'a'), 'P2', {
      mode: 'base',
      scope: 'only',
      size: 'TALL',
      value: { x: 7 },
    });
    const changed = commitGradeEdit(both, edit);
    expect(row(changed)).toMatchObject({ a: 127, b: 120, differenceMm: -7 });
    expect(measure(changed).rows.find((r) => r.size === 'L')?.differenceMm).toBe(0);
  });
  it('only accepts extra stations on verified native edges and rejects even small edits', () => {
    const { joined } = prepared().measure();
    const piece = joined.pieces[0];
    const contour = piece.contours[0];
    const original = contour.vertices.map((v) => v.pointMm);
    const vertices = [...contour.vertices];
    vertices.splice(1, 0, { ...vertices[0], vertexId: 'station', pointMm: { x: 40, y: 0 } });
    const assembled = {
      ...piece,
      nativeIndices: [0, 0.5, 1, 2, 3, 4],
      contours: [{ ...contour, vertices }] as typeof piece.contours,
    };
    const shifted = original.map((p) => ({ x: p.x + 123, y: p.y - 20 })).reverse();
    expect(assemblyOffset(shifted, assembled)).toEqual({ x: 123, y: -20 });
    shifted[1].x += 0.01;
    expect(assemblyOffset(shifted, assembled)).toBeUndefined();
    vertices[1] = { ...vertices[1], pointMm: { x: 40, y: 0.01 } };
    expect(assemblyOffset(original, assembled)).toBeUndefined();
  });
  it('keeps both walk contacts in their own sheet frames and drops failed assemblies', () => {
    const { model, joined } = prepared().measure();
    const cut = joined.seams[0];
    const seam = {
      ...cut,
      stitchOn: 'sewing' as const,
      sideA: { ...cut.sideA, fitSewingSamples: cut.sideA.samples },
      sideB: { ...cut.sideB, fitSewingSamples: cut.sideB.samples },
    };
    const size = { ...joined, seams: [seam], projection: { ...joined.projection, sizeToken: 'L' } };
    const entry = { size: 'L', fixture: size };
    const read = (issue?: string) =>
      pairReadings(
        joined,
        model,
        gradeScene(model),
        joined.seams[0],
        undefined,
        undefined,
        'L',
        new Map([['L', { ...entry, issue }]]),
      )[0];
    const row = read();
    const walk = makeGradeWalk(row)!;
    const original = walkSample(walk, 0.5)!;
    const offsets = new Map([
      ['a', { x: 5, y: -3 }],
      ['b', { x: -10, y: 15 }],
    ]);
    const sample = walkSample({ ...walk, row: { ...row, offsets } }, 0.5)!;
    expect(sample.contacts).toHaveLength(2);
    for (const [i, c] of sample.contacts.entries()) {
      const d = offsets.get(c.pieceId)!;
      expect(c.at.x).toBeCloseTo(original.contacts[i].at.x + d.x);
      expect(c.at.y).toBeCloseTo(original.contacts[i].at.y + d.y);
    }
    expect(sample.runs[0].stations[0].pointMm.x).toBeCloseTo(
      original.runs[0].stations[0].pointMm.x + 5,
    );
    expect(read('Independent cut').reason).toBe('Independent cut');
    expect(makeGradeWalk(read('Independent cut'))).toBeUndefined();
    const height = {
      ...model,
      sheet: { ...model.sheet, heightGrid: { primary: 176, heights: [176], cells: [] } },
    };
    const mismatch = pairReadings(
      joined,
      height,
      gradeScene(height),
      cut,
      undefined,
      undefined,
      'L',
      new Map([['L', entry]]),
    )[0];
    expect(mismatch.reason).toBe('Check size and height');
    expect(makeGradeWalk(mismatch)).toBeUndefined();
  });
  it('remeasures connected seam pairs for a length target and distinguishes unavailable sizes', () => {
    for (const available of [true, false]) {
      const { model, joined } = prepared(available).measure();
      const preview = previewMeasurement(
        {
          model,
          fixture: joined,
          source: draft.fixture,
          selected: 'P2',
          size: 'L',
          choice: { side: 'before', key: 'cut', label: 'Top' },
        },
        128,
        [{ point: 'P2', axis: 'horizontal', weight: 1 }],
      );
      expect(preview.seams).toHaveLength(1);
      const seam = preview.seams[0];
      if (available) {
        expect(seam.from).toBeCloseTo(0);
        expect(seam.to).toBeCloseTo(-8);
        expect(seam.status).toBe('OUTSIDE');
      } else {
        expect(seam.status).toBe('NOT CHECKED');
        expect(seam.reason).toMatch(/No L/);
        expect(seam.to).toBeUndefined();
      }
    }
  });
  it('previews both sides of a batch using the same snapshot as commit', () => {
    const data = prepared();
    let { state } = data;
    for (const i of [0, 2, 3]) {
      const { model } = data.measure(state);
      state = saveGradeSheet(
        state,
        bindGradePoint(readPieceGrading(model.fixture, state, 'b'), 'M', i, 'Q' + i),
      );
    }
    const { model, joined } = data.measure(state);
    const edit = previewBatch(model, {
      points: ['P2'],
      across: new Map([['b', ['Q2']]]),
      mode: 'base',
      operation: 'add',
      cells: [{ axis: 'x', size: 'L' }],
      text: '4',
      unit: 'mm',
    });
    const rows = pairReadings(
      joined,
      model,
      gradeScene(model, undefined, edit),
      joined.seams[0],
      edit,
    );
    expect(rows[1]).toMatchObject({ a: 124, b: 124, differenceMm: 0 });
    const saved = commitGradeEdit(state, edit);
    expect(data.measure(saved).rows[1]).toEqual(rows[1]);
  });
  it('uses the size assembly target only for the matching operation and geometry', () => {
    const { state, measure } = prepared();
    const { model, joined } = measure();
    const seam = joined.seams[0];
    const size = {
      ...joined,
      projection: { ...joined.projection, sizeToken: 'L' },
      seams: [{ ...seam, plannedRatio: 1.05 }],
    };
    const assembly = { ...joined, chestGradeFixtures: new Map([['L', size]]) };
    const read = () => pairReadings(assembly, model, gradeScene(model), seam)[1];
    expect(read().target).toBeCloseTo(126, 8);
    expect(read().source).toBe('Ratio × 1.05');
    const inset = previewAllowance(model, 'L', { master: 'cut', mm: 10 });
    const withSeam = pairReadings(assembly, model, gradeScene(inset.layer!), seam, inset)[1];
    expect(withSeam.reason).toBe('Review updated sewing paths');
    expect(pairStatus(withSeam, 'mm', 10)).toBe('NOT CHECKED');
    expect(read().target).toBeCloseTo(126, 8);
    const change = measure(state, 5).change!;
    const moved = pairReadings(
      assembly,
      change.model,
      gradeScene(change.model, undefined, change),
      seam,
      change,
    )[1];
    expect(moved.reason).toBe('Size paths changed');
    expect(pairStatus(moved, 'mm', 10)).toBe('NOT CHECKED');
    assembly.chestGradeFixtures.set('L', { ...size, seams: [] });
    expect(read().reason).toBe('Review size operation');
  });
  it('rechecks matched notches against a saved size, with opposite 4 mm errors at equal total lengths', () => {
    const data = prepared();
    let state = data.state;
    const { joined } = data.measure();
    const features = new Map(joined.pieceFeatures);
    for (const piece of joined.pieces) {
      const key = pieceKey(piece.pieceId, piece.pieceLineKey);
      features.set(key, {
        pieceLabel: piece.pieceId,
        materialLabel: null,
        quantity: 1,
        grain: null,
        fold: null,
        internal: [],
        drills: [],
        notches: [
          {
            origin: 'operator',
            confidence: 1,
            ranges: [],
            kind: 'notch',
            at: { x: 60, y: 0 },
            seg: [
              { x: 60, y: 0 },
              { x: 60, y: 4 },
            ],
            depthMm: 4,
          },
        ],
      });
    }
    const source = { ...joined, pieceFeatures: features };
    const read = (id: string) => readPieceGrading(source, state, id);
    for (const i of [0, 2, 3])
      state = saveGradeSheet(state, bindGradePoint(read('b'), 'M', i, 'P' + i));
    for (const id of ['a', 'b']) {
      const m = read(id);
      state = markPreview(
        m,
        gradeScene(m),
        gradeArtwork(source, id, 'M'),
        { size: 'L', kind: 'notches', index: 0 },
        {
          mode: 'path',
          measure: 'start',
          value: id === 'a' ? 60 : 64,
          clockwise: false,
          start: 'P0',
          end: 'P2',
        },
      ).state;
    }
    const original = joined.seams[0];
    const seam = {
      ...original,
      stitchOn: 'sewing' as const,
      notchSections: true as const,
      sideA: { ...original.sideA, fitSewingSamples: original.sideA.samples },
      sideB: { ...original.sideB, fitSewingSamples: original.sideB.samples },
    };
    const saved = {
      ...joined,
      projection: { ...joined.projection, sizeToken: 'L' },
      seams: [seam],
    };
    const assembly = { ...source, chestGradeFixtures: new Map([['L', saved]]) };
    const model = read('a');
    const result = pairReadings(assembly, model, gradeScene(model), seam)[1];
    expect(result.reason).toBeUndefined();
    expect(result.differenceMm).toBeCloseTo(0);
    expect(result.diagnostic?.notches?.sections?.map((s) => Math.round(s.differenceMm))).toEqual([
      4, -4,
    ]);
    expect(pairStatus(result, 'mm', 2)).toBe('CHECK NOTCHES');
    expect(makeGradeWalk(result)?.plan?.sections).toHaveLength(2);
    expect(result.walkSource).not.toBe(saved);
    expect(saved.pieceFeatures).toBe(joined.pieceFeatures);
    const conflict = {
      ...source,
      chestGradeFixtures: new Map([['L', { ...saved, pieceFeatures: features }]]),
    };
    expect(pairReadings(conflict, model, gradeScene(model), seam)[1].reason).toMatch(/notch/);
    const missing = pairReadings(source, model, gradeScene(model), original)[1];
    expect(pairStatus(missing, 'mm', 2)).toBe('NOT CHECKED');
    expect(missing.reason).toMatch(/notch/);
  });
  it('uses the live rule draft, signed residual and real ratio, independent of Stack', () => {
    const { state, measure } = prepared();
    const { rows, change } = measure(state, 5);
    expect(rows[0].line).toBe('Cut');
    for (const n of [rows[0].a, rows[0].b, rows[0].target]) expect(n).toBeCloseTo(120, 8);
    expect(rows[1]).toMatchObject({ a: 125, b: 120, differenceMm: -5, differencePercent: -4 });
    expect(pairStatus(rows[1], 'mm', 3)).toBe('OUTSIDE');
    expect(pairStatus(rows[1], '%', 4)).toBe('WITHIN');
    expect(pairStatus(rows[1], '%', -1)).toBe('NOT CHECKED');
    expect(pairStatus(rows[1], 'mm', undefined)).toBe('NOT CHECKED');
    expect(measure().rows[1].differenceMm).toBe(0);
    const committed = commitGradeEdit(state, change!);
    expect(measure(committed).rows[1]).toEqual(rows[1]);
    for (const row of measure(state, 0, 1.1).rows) expect(row.target).toBeCloseTo(132, 8);
  });
  it('never promotes an absent partner, absent goal or unbound same-length ring to a pass', () => {
    const missing = prepared(false).measure().rows[1];
    expect(pairStatus(missing, 'mm', 3)).toBe('NOT CHECKED');
    expect(missing.reason).toMatch(/No L/);
    const { state, measure } = prepared();
    for (const row of measure(state, 0, 0).rows) {
      expect(row.a).toBeCloseTo(120, 8);
      expect(pairStatus(row, 'mm', 3)).toBe('NOT CHECKED');
    }
    const b = state.grading!.sheets.find((s) => s.pieceId === 'b')!;
    const lost = saveGradeSheet(state, { ...b, rows: [] });
    expect(measure(lost).rows[1].reason).toBe('Match cut stations');
  });
  it('walks the closing segment and includes an inserted station without moving the base', () => {
    const { measure } = prepared(true, 1, true);
    const { model } = measure();
    const split = insertGradePoint(model, 'new', 4, 0.25);
    const { rows } = measure(split);
    expect(rows[1].paths[0]).toHaveLength(4);
    expect(rows[1].a).toBeCloseTo(180);
    const draft = previewGradeEdit(measure(split).model, 'new', {
      mode: 'base',
      scope: 'only',
      size: 'L',
      value: { x: -25 },
    });
    const adjusted = measure(commitGradeEdit(split, draft)).rows;
    expect(adjusted[1].a).toBeGreaterThan(180);
    expect(adjusted[0].a).toBeCloseTo(180);
  });
});
